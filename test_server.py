import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import server


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.original=server.DB
        server.DB=Path(self.tmp.name)/'test.sqlite3'
        server.init()
        with server.connect() as c:
            c.execute("INSERT INTO subjects(id,name,color,goal) VALUES(1,'Test subject','#8165d9',5)")

    def tearDown(self):
        server.DB=self.original
        self.tmp.cleanup()

    def test_empty_and_clear_preserves_real_sessions(self):
        self.assertEqual(server.state()['tasks'],[])
        with server.connect() as c:
            c.execute("INSERT INTO tasks(uid,subject_id,title,due,demo) VALUES('demo',1,'Example',?,1)",(server.stamp(server.now()),))
            c.execute("INSERT INTO sessions VALUES('demo-test',1,50,?)",(server.stamp(server.now()),))
        server.mutate('/api/sessions',{'id':'real','subject_id':1,'minutes':50})
        server.mutate('/api/clear-demo',{})
        state=server.state()
        self.assertEqual(state['tasks'],[])
        self.assertEqual([r['id'] for r in state['sessions']],['real'])

    def test_ical_dates_and_folding(self):
        data='BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:abc\r\nSUMMARY:Lab\\, report\r\n continued\r\nDTSTART:20270110T150000Z\r\nEND:VEVENT\r\nEND:VCALENDAR'
        events=server.parse_ical(data)
        self.assertEqual(events[0][0],'abc')
        self.assertEqual(events[0][1],'Lab, reportcontinued')
        self.assertEqual(events[0][2],'2027-01-10T15:00:00+00:00')

    def test_sync_preserves_status_and_removes_deleted(self):
        with server.connect() as c:
            fid=c.execute('INSERT INTO feeds(url,subject_id) VALUES(?,?)',('https://example.com/feed',1)).lastrowid
        with patch.object(server,'fetch_calendar',return_value=[('a','First',server.stamp(server.now()+dt.timedelta(days=2))),('b','Second',server.stamp(server.now()+dt.timedelta(days=3)))]):
            server.sync_feed(fid)
        first=next(t for t in server.state()['tasks'] if t['uid']=='a')
        server.mutate('/api/task-status',{'id':first['id'],'status':'complete'})
        with patch.object(server,'fetch_calendar',return_value=[('a','Updated',server.stamp(server.now()+dt.timedelta(days=2)))]):
            server.sync_feed(fid)
        tasks=[t for t in server.state()['tasks'] if t['feed_id']==fid]
        self.assertEqual(len(tasks),1)
        self.assertEqual(tasks[0]['status'],'complete')
        self.assertEqual(tasks[0]['title'],'Updated')
        self.assertIsNotNone(tasks[0]['completed_at'])

    def test_session_idempotency_and_settings_validation(self):
        for _ in range(2):
            server.mutate('/api/sessions',{'id':'same','subject_id':1,'minutes':50})
        self.assertEqual(len([s for s in server.state()['sessions'] if s['id']=='same']),1)
        with self.assertRaises(ValueError):
            server.mutate('/api/settings',{'timer':{'focus':0}})
        self.assertEqual(server.state()['settings']['timer']['focus'],50)

    def test_private_calendar_rejected(self):
        with self.assertRaises(ValueError):
            server.validate_url('http://127.0.0.1/calendar.ics')

    def test_file_calendar_and_backup_round_trip(self):
        ics='BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:lab-1\nSUMMARY:Lab\nDTSTART:20270110T150000Z\nEND:VEVENT\nEND:VCALENDAR'
        server.mutate('/api/feeds',{'ics':ics,'subject_id':1})
        b=server.backup()
        self.assertEqual(len(b['tasks']),1)
        self.assertTrue(b['feeds'][0]['url'].startswith('local:'))
        server.DB=Path(self.tmp.name)/'restored.sqlite3'
        server.init()
        server.mutate('/api/restore',b)
        server.mutate('/api/restore',b)
        self.assertEqual(len(server.state()['tasks']),1)
        self.assertEqual(len(server.state()['subjects']),1)
        fid=server.state()['feeds'][0]['id']
        server.mutate('/api/sync',{'id':fid,'ics':ics.replace('SUMMARY:Lab','SUMMARY:Updated lab')})
        self.assertEqual(server.state()['tasks'][0]['title'],'Updated lab')

    def test_url_import_with_empty_file_field(self):
        with patch.object(server,'validate_url',return_value='https://example.com/cal'), patch.object(server,'fetch_calendar',return_value=[('id','Assignment','2027-01-10T15:00:00+00:00')]):
            server.mutate('/api/feeds',{'url':'https://example.com/cal','ics':'','subject_id':1})
        self.assertEqual(len(server.state()['tasks']),1)

    def test_email_configuration_and_test(self):
        original=server.SMTP_PASSWORD
        try:
            server.mutate('/api/settings',{'timer':{'focus':50,'break':10,'cycles':1},'music':'',
                'emailEnabled':True,'smtpPassword':'test-secret',
                'smtp':{'host':'smtp.example.com','port':'587','user':'student','from':'a@example.com','to':'b@example.com'}})
            with patch.object(server,'deliver_mail') as deliver:
                server.mutate('/api/test-email',{})
                deliver.assert_called_once()
            self.assertTrue(server.state()['smtpPasswordConfigured'])
            self.assertNotIn('test-secret',json.dumps(server.backup()))
            self.assertNotIn('test-secret',json.dumps(server.state()))
        finally:
            server.SMTP_PASSWORD=original

    def test_reminder_sends_once(self):
        original=server.SMTP_PASSWORD
        try:
            server.mutate('/api/settings',{'timer':{'focus':50,'break':10,'cycles':1},'emailEnabled':True,
                'smtpPassword':'test-secret','smtp':{'host':'smtp.example.com','port':'587','to':'b@example.com'}})
            with server.connect() as c:
                c.execute("INSERT INTO tasks(uid,subject_id,title,due) VALUES('due',1,'Assignment',?)",
                          (server.stamp(server.now()+dt.timedelta(hours=47)),))
            with patch.object(server,'deliver_mail') as deliver:
                server.reminder_tick()
                server.reminder_tick()
                deliver.assert_called_once()
        finally:
            server.SMTP_PASSWORD=original


if __name__=='__main__':
    unittest.main()
