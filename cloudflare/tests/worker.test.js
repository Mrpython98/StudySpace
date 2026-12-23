import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";
import { initial, analyze, mutate, importBackup } from "../src/workspace.js";
import { ensureFeatures, featureAction, parseCalendar, calendarAction } from "../src/features.js";

function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("../migrations/0001_init.sql", import.meta.url),"utf8"));
  sql.exec(readFileSync(new URL("../migrations/0002_reminders.sql", import.meta.url),"utf8"));
  const prepare = (query, values=[]) => ({
    bind: (...v) => prepare(query,v),
    first: async () => sql.prepare(query).get(...values) || null,
    all: async () => ({results:sql.prepare(query).all(...values)}),
    run: async () => ({meta:{changes:Number(sql.prepare(query).run(...values).changes)}})
  });
  return {prepare, batch: async statements => Promise.all(statements.map(s=>s.run())), close:()=>sql.close()};
}
test("accounts, isolation, origin checks, planning and logout", async () => {
  const db = database(), env = {DB:db, ASSETS:{fetch:async()=>new Response("asset")}};
  async function request(path, data, cookie, origin="https://study.test") {
    const headers = {"Origin":origin,"Content-Type":"application/json","CF-Connecting-IP":"127.0.0.1"};
    if (cookie) headers.Cookie = cookie;
    return worker.fetch(new Request("https://study.test"+path, {
      method:data === undefined ? "GET" : "POST", headers, body:data === undefined ? undefined : JSON.stringify(data)
    }),env);
  }
  try {
    const reg = await request("/api/register",{name:"Student",email:"student@example.com",password:"long-password-123"});
    assert.equal(reg.status,200);
    const cookie = reg.headers.get("Set-Cookie").split(";")[0];
    assert.match(reg.headers.get("Set-Cookie"),/HttpOnly.*SameSite=Strict/);
    assert.equal((await request("/api/action",{action:"agent.run"},cookie,"https://evil.test")).status,403);
    const saved = await request("/api/action",{action:"save",kind:"assignments",item:{
      title:"Essay",subject:"History",due:new Date(Date.now()+86400000).toISOString(),minutes:30}},cookie);
    const s = await saved.json();
    assert.equal(s.assignments.length,1); assert.ok(s.proposals.length);
    const accepted = await request("/api/action",{action:"agent.accept",id:s.proposals[0].id},cookie);
    assert.equal((await accepted.json()).plans.length,1);
    const second = await request("/api/register",{name:"Other",email:"other@example.com",password:"long-password-456"});
    assert.equal((await second.json()).assignments.length,0);
    assert.equal((await request("/api/login",{email:"student@example.com",password:"wrong-password"})).status,401);
    assert.equal((await request("/api/login",{email:"student@example.com",password:"long-password-123"})).status,200);
    assert.equal((await request("/api/logout",{},cookie)).status,200);
    assert.equal((await request("/api/state",undefined,cookie)).status,401);
  } finally { db.close(); }
});
test("subjects, preferences, calendar sync and legacy migration", async()=>{
  const s=ensureFeatures(initial(60));
  featureAction(s,{action:"subject.save",name:"Physics",color:"#aabbcc",goal:180});
  featureAction(s,{action:"preferences",focus:50,break:10,cycles:4,musicUrl:"https://open.spotify.com/playlist/abc"});
  mutate(s,{action:"settings",weeklyMinutes:300,dailyLimit:3,autoPlan:false,offsetMinutes:60});
  assert.equal(s.settings.timer.focus,50);
  const ics="BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:one\r\nSUMMARY:Lab\\, report\r\nDTSTART:20261224T120000Z\r\nEND:VEVENT\r\nEND:VCALENDAR";
  assert.equal(parseCalendar(ics)[0].title,"Lab, report");
  calendarAction(s,{action:"feed.add",subject:"Physics"},ics);
  const f=s.feeds[0], a=s.assignments[0]; a.done=true;a.status="complete";
  calendarAction(s,{action:"feed.sync",id:f.id},ics.replace("Lab\\, report","Updated"));
  assert.equal(s.assignments[0].id,a.id);assert.equal(s.assignments[0].done,true);
  assert.equal(s.assignments[0].title,"Updated");
  featureAction(s,{action:"subject.save",id:s.subjects[0].id,name:"Mechanics",color:"#aabbcc",goal:240});
  assert.equal(s.assignments[0].subject,"Mechanics");assert.equal(f.subject,"Mechanics");
  assert.throws(()=>calendarAction(s,{action:"feed.add",subject:"Physics",url:"https://127.0.0.1/x"},ics),/public HTTPS/);
  featureAction(s,{action:"feed.delete",id:f.id});assert.equal(s.assignments.length,0);
  await importBackup(s,{format:"studyspace-pages-backup-v1",subjects:[{id:1,name:"Math",color:"#abcdef",goal:2}],
    feeds:[],tasks:[{title:"Exam",subject_id:1,due:"2027-01-01T12:00:00Z",status:"late",manual:true}],sessions:[]});
  assert.equal(s.subjects.find(x=>x.name==="Math").goal,120);
  assert.equal(s.assignments[0].status,"late");
});
test("workspace review and import are validated", async () => {
  const s = initial();
  mutate(s,{action:"save",kind:"cards",item:{title:"Question",answer:"Answer"}});
  assert.ok(analyze(s).some(p=>p.kind==="recall"));
  mutate(s,{action:"review",id:s.cards[0].id,good:true});
  assert.equal(s.cards[0].step,1);
  const b = {format:"studyspace-cloud-v1",data:{notes:[{title:"Notes",body:"Text",subject:"Math"}]}};
  await importBackup(s,b);
  assert.equal(s.notes.length,1);
  await assert.rejects(importBackup(s,b),/already been imported/);
  assert.throws(()=>mutate(s,{action:"save",kind:"assignments",item:{title:"Bad",due:"bad"}}),/Invalid date/);
});
