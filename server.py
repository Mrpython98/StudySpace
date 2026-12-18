import argparse
import contextlib
import datetime as dt
import email.message
import http.server
import ipaddress
import json
import os
import re
import socket
import sqlite3
import ssl
import threading
import time
import urllib.parse
import urllib.request
import smtplib
import uuid
import webbrowser
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

ROOT = Path(__file__).resolve().parent
DB = ROOT / 'studyspace.sqlite3'
UTC = dt.timezone.utc
OFFSETS = (48, 24, 12, 6, 3)
STOP = threading.Event()
SMTP_PASSWORD = os.environ.get('STUDYSPACE_SMTP_PASSWORD','')
MAIL_LOCK = threading.Lock()


@contextlib.contextmanager
def connect():
    c = sqlite3.connect(DB, timeout=15)
    c.row_factory = sqlite3.Row
    c.execute('PRAGMA foreign_keys=ON')
    try:
        with c:
            yield c
    finally:
        c.close()


def now():
    return dt.datetime.now(UTC)


def stamp(d):
    return d.astimezone(UTC).isoformat()


def parse_stamp(value):
    d=dt.datetime.fromisoformat(str(value).replace('Z','+00:00'))
    if d.tzinfo is None: raise ValueError('Date must include a timezone.')
    return d


def init():
    with connect() as c:
        c.executescript('''
        CREATE TABLE IF NOT EXISTS subjects(id INTEGER PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, goal REAL NOT NULL DEFAULT 3);
        CREATE TABLE IF NOT EXISTS feeds(id INTEGER PRIMARY KEY, url TEXT UNIQUE NOT NULL, subject_id INTEGER REFERENCES subjects(id), synced TEXT);
        CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY, feed_id INTEGER REFERENCES feeds(id), uid TEXT NOT NULL, subject_id INTEGER REFERENCES subjects(id), title TEXT NOT NULL, due TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', demo INTEGER NOT NULL DEFAULT 0, UNIQUE(feed_id,uid));
        CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id), minutes REAL NOT NULL, ended TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sent(task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE, hours INTEGER, PRIMARY KEY(task_id,hours));
        CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY, at TEXT, message TEXT);
        ''')
        if 'completed_at' not in {r['name'] for r in c.execute('PRAGMA table_info(tasks)')}:
            c.execute('ALTER TABLE tasks ADD COLUMN completed_at TEXT')
        if not c.execute("SELECT 1 FROM settings WHERE key='initialized'").fetchone():
            c.execute("INSERT INTO settings VALUES('initialized','true')")
        if not setting(c,'samplesRemoved',False):
            if c.execute('SELECT 1 FROM tasks WHERE demo=1 LIMIT 1').fetchone() or c.execute("SELECT 1 FROM sessions WHERE id LIKE 'demo-%' LIMIT 1").fetchone():
                remove_samples(c)
            put(c,'samplesRemoved',True)


def remove_samples(c):
    c.execute('DELETE FROM tasks WHERE demo=1')
    c.execute("DELETE FROM sessions WHERE id LIKE 'demo-%'")
    for sid,name in [(1,'Mathematics'),(2,'Computer Science'),(3,'Physics')]:
        c.execute('''DELETE FROM subjects WHERE id=? AND name=?
            AND NOT EXISTS(SELECT 1 FROM tasks WHERE subject_id=?)
            AND NOT EXISTS(SELECT 1 FROM sessions WHERE subject_id=?)
            AND NOT EXISTS(SELECT 1 FROM feeds WHERE subject_id=?)''',(sid,name,sid,sid,sid))


def setting(c,key,default=None):
    r=c.execute('SELECT value FROM settings WHERE key=?',(key,)).fetchone()
    return json.loads(r['value']) if r else default


def put(c,key,value):
    c.execute('INSERT OR REPLACE INTO settings VALUES(?,?)',(key,json.dumps(value)))


def validate_url(url):
    p=urllib.parse.urlsplit(url)
    if p.scheme not in ('https','http') or not p.hostname or p.username or p.password or p.port not in (None,80,443):
        raise ValueError('Use a public HTTP or HTTPS calendar URL.')
    for item in socket.getaddrinfo(p.hostname,p.port or (443 if p.scheme=='https' else 80),type=socket.SOCK_STREAM):
        if not ipaddress.ip_address(item[4][0]).is_global:
            raise ValueError('Calendar URLs must resolve to a public address.')
    return url


class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        return super().redirect_request(req,fp,code,msg,headers,validate_url(newurl))


def fetch_calendar(url):
    validate_url(url)
    opener=urllib.request.build_opener(SafeRedirect())
    with opener.open(urllib.request.Request(url,headers={'User-Agent':'StudySpace/1.0'}),timeout=20) as r:
        data=r.read(5_000_001)
    if len(data)>5_000_000:
        raise ValueError('Calendar exceeds 5 MB.')
    return parse_ical(data.decode('utf-8-sig',errors='replace'))


def unescape(s):
    return re.sub(r'\\([nN,;\\])',lambda m: '\n' if m[1] in 'nN' else m[1],s)


def parse_ical(raw):
    if 'BEGIN:VCALENDAR' not in raw:
        raise ValueError('The URL did not return an iCalendar feed.')
    raw=re.sub(r'\r?\n[ \t]','',raw)
    events=[]
    for block in raw.split('BEGIN:VEVENT')[1:]:
        props={}
        for line in block.split('END:VEVENT')[0].splitlines():
            if ':' in line:
                key,val=line.split(':',1)
                props[key.split(';')[0].upper()]=(key,val)
        if 'DTSTART' not in props or 'SUMMARY' not in props or props.get('STATUS',('',''))[1]=='CANCELLED':
            continue
        key,value=props['DTSTART']
        try:
            if value.endswith('Z'):
                d=dt.datetime.strptime(value,'%Y%m%dT%H%M%SZ').replace(tzinfo=UTC)
            else:
                d=dt.datetime.strptime(value,'%Y%m%dT%H%M%S' if 'T' in value else '%Y%m%d')
                match=re.search(r'TZID=([^;:]+)',key,re.I)
                if match:
                    try:
                        tz=ZoneInfo(match[1].strip('"'))
                    except ZoneInfoNotFoundError:
                        raise ValueError('Unknown calendar timezone. Install tzdata with pip.')
                    d=d.replace(tzinfo=tz)
                else:
                    d=d.astimezone()
            uid=props.get('UID',('',props['SUMMARY'][1]+'|'+value))[1]
            if 'RECURRENCE-ID' in props:
                uid+='|'+props['RECURRENCE-ID'][1]
            events.append((uid,unescape(props['SUMMARY'][1])[:250],stamp(d)))
        except ValueError as e:
            if 'timezone' in str(e):
                raise
    return events


def sync_feed(feed_id,raw=None):
    with connect() as c:
        f=c.execute('SELECT * FROM feeds WHERE id=?',(feed_id,)).fetchone()
        if not f:
            raise ValueError('Calendar not found.')
        if raw is None and f['url'].startswith('local:'):
            raise ValueError('Choose an updated calendar file.')
        events=parse_ical(raw) if raw is not None else fetch_calendar(f['url'])
        ids=set()
        for uid,title,due in events:
            ids.add(uid)
            c.execute('''INSERT INTO tasks(feed_id,uid,subject_id,title,due) VALUES(?,?,?,?,?)
                ON CONFLICT(feed_id,uid) DO UPDATE SET title=excluded.title,due=excluded.due,subject_id=excluded.subject_id''',(feed_id,uid,f['subject_id'],title,due))
        for row in c.execute('SELECT id,uid FROM tasks WHERE feed_id=?',(feed_id,)).fetchall():
            if row['uid'] not in ids:
                c.execute('DELETE FROM tasks WHERE id=?',(row['id'],))
        c.execute('UPDATE feeds SET synced=? WHERE id=?',(stamp(now()),feed_id))
        return len(ids)


def reminder_tick():
    with connect() as c:
        if not setting(c,'emailEnabled',False):
            return
        config=setting(c,'smtp',{})
        password=SMTP_PASSWORD
        if not config.get('host') or not config.get('to') or not password:
            return
        for task in c.execute("SELECT * FROM tasks WHERE status='open' AND demo=0").fetchall():
            left=(dt.datetime.fromisoformat(task['due'])-now()).total_seconds()/3600
            if left<=0:
                continue
            # Send only the most recent threshold crossed, avoiding a burst after downtime.
            eligible=[h for h in OFFSETS if left<=h and left>({48:24,24:12,12:6,6:3,3:0}[h])]
            for h in eligible:
                if c.execute('SELECT 1 FROM sent WHERE task_id=? AND hours=?',(task['id'],h)).fetchone():
                    continue
                msg=email.message.EmailMessage()
                msg['From']=config.get('from') or config['to']
                msg['To']=config['to']
                msg['Subject']='StudySpace reminder: '+task['title'].replace('\n',' ')
                msg.set_content(f"{task['title']} is due in approximately {h} hours.\nDue: {task['due']}\n")
                try:
                    deliver_mail(config,password,msg)
                    c.execute('INSERT OR IGNORE INTO sent VALUES(?,?)',(task['id'],h))
                except Exception:
                    c.execute('INSERT INTO logs(at,message) VALUES(?,?)',(stamp(now()),'Email delivery failed. Check SMTP settings.'))
        c.execute('DELETE FROM logs WHERE id NOT IN (SELECT id FROM logs ORDER BY id DESC LIMIT 100)')


def deliver_mail(config,password,msg):
    port=int(config.get('port') or 587)
    with MAIL_LOCK:
        if port==465:
            client=smtplib.SMTP_SSL(config['host'],port,timeout=15,context=ssl.create_default_context())
        else:
            client=smtplib.SMTP(config['host'],port,timeout=15)
        with client as smtp:
            if port!=465: smtp.starttls(context=ssl.create_default_context())
            if config.get('user'): smtp.login(config['user'],password)
            smtp.send_message(msg)


def worker():
    while not STOP.is_set():
        try:
            reminder_tick()
        except Exception:
            pass
        STOP.wait(60)


def state():
    with connect() as c:
        rows=lambda sql:[dict(r) for r in c.execute(sql)]
        return dict(subjects=rows('SELECT * FROM subjects ORDER BY id'),tasks=rows('SELECT * FROM tasks ORDER BY due'),
                    sessions=rows('SELECT * FROM sessions ORDER BY ended DESC'),
                    feeds=rows("SELECT id,subject_id,synced,CASE WHEN url LIKE 'local:%' THEN 'file' ELSE 'url' END AS kind FROM feeds ORDER BY id"),
                    settings={k:setting(c,k,v) for k,v in [('timer',{'focus':50,'break':10,'cycles':1}),('music',''),('emailEnabled',False),('smtp',{})]},
                    smtpPasswordConfigured=bool(SMTP_PASSWORD),
                    logs=rows('SELECT at,message FROM logs ORDER BY id DESC LIMIT 20'))


def backup():
    with connect() as c:
        rows=lambda sql:[dict(r) for r in c.execute(sql)]
        return dict(format='studyspace-backup-v1',subjects=rows('SELECT * FROM subjects'),
                    tasks=rows('SELECT * FROM tasks WHERE demo=0'),feeds=rows('SELECT * FROM feeds'),
                    sessions=rows("SELECT * FROM sessions WHERE id NOT LIKE 'demo-%'"),
                    settings={'timer':setting(c,'timer',{'focus':50,'break':10,'cycles':1}),'music':setting(c,'music','')})


def restore(c,b):
    if not isinstance(b,dict) or b.get('format')!='studyspace-backup-v1':
        raise ValueError('Choose a StudySpace backup file.')
    if any(not isinstance(b.get(k),list) or len(b[k])>50000 for k in ('subjects','tasks','feeds','sessions')):
        raise ValueError('Invalid backup contents.')
    subjects={}
    for s in b['subjects']:
        name=str(s['name']).strip()[:80]; color=str(s['color']); goal=float(s['goal'])
        if not name or not re.fullmatch(r'#[0-9a-fA-F]{6}',color) or not 0<goal<=168:
            raise ValueError('Invalid subject in backup.')
        old=c.execute('SELECT id FROM subjects WHERE name=?',(name,)).fetchone()
        subjects[s['id']]=old['id'] if old else c.execute('INSERT INTO subjects(name,color,goal) VALUES(?,?,?)',(name,color,goal)).lastrowid
    feeds={}
    for f in b['feeds']:
        url=str(f.get('url',''))
        p=urllib.parse.urlsplit(url)
        if not url.startswith('local:') and (p.scheme not in ('http','https') or not p.hostname or p.username or p.password):
            raise ValueError('Invalid calendar URL in backup.')
        sid=subjects[f['subject_id']]
        old=c.execute('SELECT id FROM feeds WHERE url=?',(url,)).fetchone()
        feeds[f['id']]=old['id'] if old else c.execute('INSERT INTO feeds(url,subject_id,synced) VALUES(?,?,?)',(url,sid,f.get('synced'))).lastrowid
    for t in b['tasks']:
        sid=subjects[t['subject_id']]; fid=feeds.get(t.get('feed_id'))
        if not fid:
            # File-imported calendars have no server URL. Keep their tasks as a local feed.
            continue
        due=stamp(parse_stamp(t['due']))
        status=t.get('status','open')
        if status not in ('open','complete','missed','late'): raise ValueError('Invalid assignment status.')
        c.execute('''INSERT INTO tasks(feed_id,uid,subject_id,title,due,status,completed_at) VALUES(?,?,?,?,?,?,?)
            ON CONFLICT(feed_id,uid) DO NOTHING''',(fid,str(t['uid'])[:500],sid,str(t['title'])[:250],due,status,t.get('completed_at')))
    for s in b['sessions']:
        minutes=float(s['minutes'])
        if not 0<minutes<=240: raise ValueError('Invalid session length in backup.')
        c.execute('INSERT OR IGNORE INTO sessions VALUES(?,?,?,?)',(str(s['id'])[:100],subjects[s['subject_id']],minutes,stamp(parse_stamp(s['ended']))))


def mutate(path,data):
    global SMTP_PASSWORD
    with connect() as c:
        if path=='/api/restore':
            restore(c,data)
        elif path=='/api/subjects':
            name=str(data.get('name','')).strip()[:80]
            if not name: raise ValueError('Enter a subject name.')
            color=data.get('color','#8165d9')
            if not re.fullmatch(r'#[0-9a-fA-F]{6}',color): raise ValueError('Invalid color.')
            goal=float(data.get('goal',3))
            if not 0<goal<=168: raise ValueError('Weekly goal must be between 0 and 168 hours.')
            if data.get('id'):
                c.execute('UPDATE subjects SET name=?,color=?,goal=? WHERE id=?',(name,color,goal,int(data['id'])))
            else:
                c.execute('INSERT INTO subjects(name,color,goal) VALUES(?,?,?)',(name,color,goal))
        elif path=='/api/task-status':
            status=data.get('status')
            if status not in ('open','complete','missed','late'): raise ValueError('Invalid status.')
            c.execute('UPDATE tasks SET status=?,completed_at=? WHERE id=?',(status,stamp(now()) if status=='complete' else None,int(data['id'])))
        elif path=='/api/sessions':
            minutes=float(data['minutes'])
            if not 0<minutes<=240: raise ValueError('Invalid session length.')
            ended=parse_stamp(data['ended']) if data.get('ended') else now()
            if ended.tzinfo is None or not now()-dt.timedelta(days=365)<=ended<=now()+dt.timedelta(minutes=1):
                raise ValueError('Invalid session date.')
            c.execute('INSERT OR IGNORE INTO sessions VALUES(?,?,?,?)',(str(data['id']),int(data['subject_id']),minutes,stamp(ended)))
        elif path=='/api/feeds':
            raw=data.get('ics') or None
            url=('local:'+str(uuid.uuid4())) if raw else str(data['url']).strip().replace('webcal://','https://',1)
            if not raw: validate_url(url)
            if raw and len(raw)>5_000_000: raise ValueError('Calendar exceeds 5 MB.')
            sid=int(data['subject_id'])
            if not c.execute('SELECT 1 FROM subjects WHERE id=?',(sid,)).fetchone(): raise ValueError('Select a subject.')
            cur=c.execute('INSERT INTO feeds(url,subject_id) VALUES(?,?)',(url,sid))
            fid=cur.lastrowid
            c.commit()
            try:
                sync_feed(fid,raw)
            except Exception:
                c.execute('DELETE FROM feeds WHERE id=?',(fid,))
                raise
        elif path=='/api/sync':
            c.commit()
            raw=data.get('ics') or None
            if raw and len(raw)>5_000_000: raise ValueError('Calendar exceeds 5 MB.')
            sync_feed(int(data['id']),raw)
        elif path=='/api/feed-delete':
            fid=int(data['id'])
            c.execute('DELETE FROM tasks WHERE feed_id=?',(fid,))
            c.execute('DELETE FROM feeds WHERE id=?',(fid,))
        elif path=='/api/clear-demo':
            remove_samples(c)
        elif path=='/api/settings':
            t=data.get('timer',{})
            timer={k:int(t.get(k,v)) for k,v in [('focus',50),('break',10),('cycles',1)]}
            if not (1<=timer['focus']<=120 and 1<=timer['break']<=60 and 1<=timer['cycles']<=8): raise ValueError('Invalid timer settings.')
            put(c,'timer',timer)
            music=str(data.get('music','')).strip()
            if music and urllib.parse.urlsplit(music).scheme not in ('https','http'): raise ValueError('Use an HTTP or HTTPS music link.')
            put(c,'music',music)
            smtp=data.get('smtp',{})
            clean={k:str(smtp.get(k,'')).strip()[:250] for k in ('host','port','user','from','to')}
            if clean['port'] and not (clean['port'].isdigit() and 1<=int(clean['port'])<=65535):
                raise ValueError('Enter a valid SMTP port.')
            candidate=str(data.get('smtpPassword') or SMTP_PASSWORD)
            if clean['host'].lower()=='smtp.gmail.com':
                candidate=''.join(candidate.split())
            if data.get('emailEnabled') and (not clean['host'] or not clean['to'] or not candidate):
                raise ValueError('Enter the SMTP host, recipient, and password before enabling email.')
            put(c,'smtp',clean)
            put(c,'emailEnabled',bool(data.get('emailEnabled')))
            SMTP_PASSWORD=candidate
        elif path=='/api/test-email':
            config=setting(c,'smtp',{})
            if not SMTP_PASSWORD or not config.get('host') or not config.get('to'):
                raise ValueError('Save SMTP settings and a password first.')
            msg=email.message.EmailMessage()
            msg['From']=config.get('from') or config['to']
            msg['To']=config['to']
            msg['Subject']='StudySpace test reminder'
            msg.set_content('Your StudySpace email reminders are configured.')
            try: deliver_mail(config,SMTP_PASSWORD,msg)
            except Exception: raise ValueError('Test email failed. Check the host, port, and credentials.')
            c.execute('INSERT INTO logs(at,message) VALUES(?,?)',(stamp(now()),'Test email sent.'))
        else:
            raise ValueError('Unknown endpoint.')


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def reply(self,status,body,ctype='application/json'):
        if ctype=='application/json': body=json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type',ctype)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self.valid_host(): return self.reply(403,{'error':'Host rejected.'})
        if self.path=='/api/state': return self.reply(200,state())
        if self.path=='/api/backup': return self.reply(200,backup())
        files={'/':('server-index.html','text/html; charset=utf-8'),'/app.js':('app.js','text/javascript; charset=utf-8'),'/style.css':('style.css','text/css; charset=utf-8')}
        item=files.get(self.path.split('?')[0])
        if not item: return self.reply(404,{'error':'Not found'})
        self.reply(200,(ROOT/item[0]).read_bytes(),item[1])

    def do_POST(self):
        if not self.valid_host(): return self.reply(403,{'error':'Host rejected.'})
        # Reject browser cross-origin requests to the local service.
        origin=self.headers.get('Origin')
        if origin and origin not in ('http://127.0.0.1:'+str(self.server.server_port),'http://localhost:'+str(self.server.server_port)):
            return self.reply(403,{'error':'Origin rejected.'})
        try:
            size=int(self.headers.get('Content-Length',0))
            if size>10_000_000: raise ValueError('Request too large.')
            data=json.loads(self.rfile.read(size))
            mutate(self.path,data)
            self.reply(200,state())
        except Exception as e:
            message=str(e) if isinstance(e,(ValueError,KeyError,sqlite3.IntegrityError)) else 'Operation failed. Check the calendar URL or network connection.'
            self.reply(400,{'error':message})

    def valid_host(self):
        return self.headers.get('Host','') in (f'127.0.0.1:{self.server.server_port}',f'localhost:{self.server.server_port}')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=8765)
    parser.add_argument('--open',action='store_true',help='Open the workspace in your browser')
    args=parser.parse_args()
    init()
    threading.Thread(target=worker,daemon=True).start()
    server=http.server.ThreadingHTTPServer(('127.0.0.1',args.port),Handler)
    print(f'StudySpace running at http://127.0.0.1:{args.port}',flush=True)
    if args.open:
        threading.Timer(0.5,lambda:webbrowser.open(f'http://127.0.0.1:{args.port}')).start()
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally:
        STOP.set()
        server.server_close()
