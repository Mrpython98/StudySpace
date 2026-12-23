"use strict";
paths.goals='<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>';
paths.feed='<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>';
paths.music='<path d="M9 18V5l11-2v13M9 9l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/>';
paths.game='<path d="M7 8h10c3 0 4 4 5 8s-2 5-4 2l-2-2H8l-2 2c-3 3-5 0-4-2s2-8 5-8zM7 10v4m-2-2h4m7-1h.1m3 2h.1"/>';
pages.splice(3,0,["Calendars","feed"],["Weekly goals","goals"]);
const oldRender=render, oldCollection=collection, oldSettings=settings, oldFocus=focus;
const oldHandle=handleAction, oldItemForm=itemForm, oldPrepare=prepareImport;
let assignmentFilter="all", assignmentSort="soon", assignmentSubject="all", assignmentQuery="";
let gameInterval=null, gameScore=0;
const subjectColor=n=>S.subjects?.find(x=>x.name===n)?.color || "#a997ff";
const subjectOptions=(selected="")=>'<option value="General">General</option>'+
  (selected && selected!=="General" && !(S.subjects||[]).some(x=>x.name===selected)?'<option selected>'+esc(selected)+'</option>':"")+(S.subjects||[]).filter(x=>x.name!=="General")
  .map(x=>'<option value="'+esc(x.name)+'" '+(x.name===selected?"selected":"")+'>'+esc(x.name)+'</option>').join("");
const selectField=(label,name,options)=>'<div class="field"><label for="f_'+name+'">'+esc(label)+'</label><select id="f_'+name+'" name="'+name+'">'+options+'</select></div>';
const submitBtn=label=>'<button class="btn primary" type="submit">'+esc(label)+'</button>';
function goalsPage() {
  const vals=weekly(), total=vals.reduce((a,b)=>a+b,0);
  return head("Study targets","Weekly goals","Set a study target for each subject and track completed focus time.",btn("Add subject","subject.new","plus","primary"))+
    '<div class="metrics">'+metric("timer",hours(total)+"h","Studied this week")+metric("target",S.subjects.length,"Subjects")+metric("chart",hours(S.settings.weeklyMinutes)+"h","Overall target")+'</div>'+
    '<section class="panel section-space"><div class="panel-head"><h2>Subject targets</h2></div>'+
    (S.subjects.map(x=>{
      const studied=S.sessions.filter(r=>r.subject===x.name && weekDays().some(d=>dayKey(d)===dayKey(new Date(r.ended)))).reduce((n,r)=>n+r.minutes,0);
      const pct=Math.min(100,Math.round(studied/x.goal*100));
      return '<div class="subject-goal"><div class="row"><i class="subject-dot" style="background:'+esc(x.color)+'"></i><div class="grow"><b>'+esc(x.name)+'</b><small>'+hours(studied)+' / '+hours(x.goal)+' hours</small></div>'+
        btn("Edit","subject.edit","note","small",x.id)+btn("Remove","subject.delete","close","small",x.id)+'</div><div class="progress"><i style="width:'+pct+'%"></i></div></div>';
    }).join("")||empty("Add a subject to track a weekly goal."))+'</section>';
}
function subjectForm(id="") {
  const x=S.subjects.find(v=>v.id===id)||{name:"",color:"#a997ff",goal:180};
  dialog(id?"Edit subject":"Add subject",'<form id="subjectForm" data-id="'+esc(id)+'">'+
    field("Subject name","subjectName","text",x.name,"required maxlength=80")+
    field("Color","subjectColor","color",x.color,"required")+
    field("Weekly target (minutes)","subjectGoal","number",x.goal,"required min=15 max=10080")+
    '<div class="actions">'+submitBtn("Save subject")+btn("Cancel","dialog.close")+'</div></form>');
}
function calendarsPage() {
  return head("Coursework sources","Calendars","Import an .ics file or connect a public HTTPS calendar URL.",btn("Import calendar","feed.new","plus","primary"))+
    '<section class="panel">'+(S.feeds.map(f=>row(f.subject,f.kind==="url"?"URL · synced "+localDate(f.synced):"File · imported "+localDate(f.synced),
      btn("Sync","feed.sync","refresh","small",f.id)+btn("Remove","feed.delete","close","small",f.id))).join("")||empty("No calendars connected yet."))+
    '</section><p class="caption">Sync preserves completion status for matching events. Recurring events are imported as listed in the feed.</p>';
}
function feedForm(id="") {
  const f=S.feeds.find(x=>x.id===id);
  if (f?.kind==="url") return action("feed.sync",{id}).then(ok=>{if(ok)toast("Calendar synced")});
  dialog(f?"Update calendar file":"Import calendar",'<form id="feedForm" data-id="'+esc(id)+'">'+
    (!f?selectField("Subject","feedSubject",subjectOptions()):"")+
    '<div class="field"><label for="feedFile">Calendar file (.ics)</label><input id="feedFile" type="file" accept=".ics,text/calendar"></div>'+
    (!f?field("Or public HTTPS calendar URL","feedUrl","url","","placeholder=https://example.edu/calendar.ics"):"")+
    '<p class="caption">Calendar URLs are stored privately in your workspace for future syncs.</p><div class="actions">'+submitBtn(f?"Update file":"Import")+btn("Cancel","dialog.close")+'</div></form>');
}
function assignmentPage() {
  return head("Coursework","Assignments","Track deadlines, status and calendar imports.",'<div class="actions">'+
    btn("Import calendar","feed.new","calendar")+btn("Add assignment","new","plus","primary","assignments")+'</div>')+
    '<section class="panel"><div class="toolbar"><input id="assignmentSearch" type="search" placeholder="Search assignments" value="'+esc(assignmentQuery)+'" aria-label="Search assignments">'+
    '<select id="assignmentFilter" aria-label="Status">'+["all","open","overdue","complete","missed","late"].map(x=>'<option '+(x===assignmentFilter?"selected":"")+' value="'+x+'">'+x[0].toUpperCase()+x.slice(1)+'</option>').join("")+'</select>'+
    '<select id="assignmentSubject" aria-label="Subject"><option value="all">All subjects</option>'+[...new Set(S.assignments.map(a=>a.subject))].map(x=>'<option '+(x===assignmentSubject?"selected":"")+'>'+esc(x)+'</option>').join("")+'</select>'+
    '<select id="assignmentSort" aria-label="Sort"><option value="soon" '+(assignmentSort==="soon"?"selected":"")+'>Due soon</option><option value="late" '+(assignmentSort==="late"?"selected":"")+'>Due latest</option></select></div><div id="assignmentRows">'+assignmentRows()+'</div></section>';
}
function assignmentRows() {
  const q=assignmentQuery.toLowerCase(), rows=S.assignments.filter(a=>{
    const status=a.status||(a.done?"complete":"open");
    return (assignmentFilter==="all" || (assignmentFilter==="overdue"?status==="open"&&Date.parse(a.due)<Date.now():status===assignmentFilter)) &&
      (assignmentSubject==="all"||a.subject===assignmentSubject) && (a.title+" "+a.subject).toLowerCase().includes(q);
  }).sort((a,b)=>(Date.parse(a.due)-Date.parse(b.due))*(assignmentSort==="soon"?1:-1));
  return rows.map(a=>row(a.title,a.subject+" · "+localDate(a.due),
    '<select class="status-select" aria-label="Status for '+esc(a.title)+'" data-status-id="'+esc(a.id)+'">'+
    ["open","complete","missed","late"].map(s=>'<option '+((a.status||(a.done?"complete":"open"))===s?"selected":"")+' value="'+s+'">'+s+'</option>').join("")+'</select>'+
    ib("Edit","edit","note","assignments:"+a.id)+ib("Delete","delete","close","assignments:"+a.id),dateTile(a.due))).join("")||empty("No matching assignments.");
}
function notesPage() {
  return head("Knowledge base","Notes","Write and organize your study notes by subject.",btn("New note","new","plus","primary","notes"))+
    '<div class="grid-cards">'+(S.notes.map(n=>'<section class="panel"><span class="tag">'+esc(n.subject)+'</span><h2 class="note-title">'+esc(n.title)+'</h2><p class="card-body">'+esc(n.body)+'</p><div class="actions">'+
      btn("Edit","edit","note","small","notes:"+n.id)+btn("Delete","delete","close","small","notes:"+n.id)+'</div></section>').join("")||'<section class="panel">'+empty("No notes yet.")+'</section>')+'</div>';
}
render=function() {
  if (!S) return oldRender();
  if (["Weekly goals","Calendars"].includes(page)) {
    root.innerHTML=nav(); $("main").innerHTML=page==="Weekly goals"?goalsPage():calendarsPage(); return;
  }
  return oldRender();
};
collection=function() {
  if(page==="Assignments") return assignmentPage();
  if(page==="Notes") return notesPage();
  return oldCollection();
};
settings=function() {
  const t=S.settings.timer||{focus:25,break:5,cycles:1};
  return oldSettings()+'<section class="panel section-space"><div class="eyebrow">Focus studio</div><h2>Timer, music and reminders</h2>'+
    '<form id="preferencesForm"><div class="form-grid">'+field("Focus minutes","prefFocus","number",t.focus,"required min=1 max=120")+
    field("Break minutes","prefBreak","number",t.break,"required min=1 max=60")+'</div>'+
    field("Focus cycles","prefCycles","number",t.cycles,"required min=1 max=8")+
    field("Music or playlist HTTPS link","prefMusic","url",S.settings.musicUrl||"","placeholder=https://")+
    '<label class="check"><input type="checkbox" name="emailReminders" '+(S.settings.emailReminders?"checked":"")+(S.capabilities?.email?"":" disabled")+
    '> Email deadline reminders to my account address</label><p class="caption">'+
    (S.capabilities?.email?"Reminders are sent at 48, 24, 12, 6 and 3 hours before deadlines.":"Email delivery requires an administrator to configure a Cloudflare email binding and allow your address. In-app reminders work now.")+
    '</p><div class="actions section-space">'+submitBtn("Save focus preferences")+'</div></form></section>';
};
focus=function() {
  const cfg=S.settings.timer||{focus:25,break:5,cycles:1};
  const reward=Number(localStorage.getItem("studyspace-reward:"+S.user.email)||0);
  const mode=timer.mode||"focus", minutes=timer.id||mode==="break"?Math.ceil(timer.remaining/60):cfg.focus;
  return head("Deep work","Focus studio","Run focus and break cycles, listen to music and track completed sessions.")+
    '<section class="panel focus-panel"><div class="eyebrow">'+(mode==="break"?"Break":"Focus")+' · Cycle '+(timer.cycle||1)+' of '+(timer.cycles||cfg.cycles)+'</div>'+
    '<div class="focus-clock" id="clock">25:00</div><div class="progress focus-ring"><i id="clockBar"></i></div>'+
    '<div class="form-grid section-space">'+selectField("Subject","focusSubject",subjectOptions(timer.subject))+
    field("Minutes","focusMinutes","number",minutes,"min=1 max=120 "+(mode==="break"?"disabled":""))+'</div>'+
    '<div class="actions">'+btn(timer.running?"Pause":mode==="break"?"Start break":"Start focus","focus.toggle",timer.running?"pause":"play","primary")+
    btn("Reset","focus.reset","refresh")+'</div></section>'+
    '<div class="dashboard-grid section-space"><section class="panel"><div class="eyebrow">Soundtrack</div><h2>Study music</h2><p class="caption">Open your saved playlist while studying.</p><div class="actions section-space">'+
    (S.settings.musicUrl?btn("Open player","music.open","music","primary"):btn("Set music link","nav","settings","small","Settings"))+'</div></section>'+
    '<section class="panel"><div class="eyebrow">Focus reward</div><h2>Quick target</h2><p class="caption">Complete a focus block to unlock five minutes of play.</p><div class="actions section-space">'+
    '<button class="btn '+(reward>Date.now()?"primary":"")+'" data-action="game.open" '+(reward>Date.now()?"":"disabled")+'>'+icon("game")+' Play game</button></div></section></div>'+
    '<section class="panel section-space"><h2>Focus cycles</h2><p class="caption">'+cfg.focus+' min focus · '+cfg.break+' min break · '+cfg.cycles+' cycles</p>'+
    btn("Customize cycles","nav","settings","small","Settings")+'</section>';
};
itemForm=function(kind,id="") {
  oldItemForm(kind,id);
  const input=host.querySelector("#f_subject");
  if (input && S.subjects.length) {
    const list=document.createElement("datalist"); list.id="subjectSuggestions";
    list.innerHTML=S.subjects.map(x=>'<option value="'+esc(x.name)+'"></option>').join("");
    input.setAttribute("list",list.id); input.after(list);
  }
};
async function completeCycle() {
  if(finishingFocus || !S || !timer.pending) return;
  const current={...timer}, cfg=S.settings.timer||{focus:25,break:5,cycles:1};
  if(current.mode==="break") {
    timer=current.cycle<(current.cycles||cfg.cycles)?
      {mode:"focus",cycle:current.cycle+1,cycles:current.cycles||cfg.cycles,subject:current.subject,duration:cfg.focus*60,remaining:cfg.focus*60,running:false,end:0}:
      {mode:"focus",cycle:1,cycles:cfg.cycles,subject:current.subject,duration:cfg.focus*60,remaining:cfg.focus*60,running:false,end:0};
    saveTimer(); render(); toast("Break complete"); return;
  }
  finishingFocus=true;
  try {
    const ok=await action("focus.complete",{id:current.id,subject:current.subject,minutes:current.duration/60,planId:current.planId||""});
    if(!ok) return;
    localStorage.setItem("studyspace-reward:"+S.user.email,String(Date.now()+300000));
    timer={mode:"break",cycle:current.cycle||1,cycles:current.cycles||cfg.cycles,subject:current.subject,
      duration:cfg.break*60,remaining:cfg.break*60,running:false,end:0};
    saveTimer(); render(); toast("Focus complete. Break and reward unlocked.");
  } finally {finishingFocus=false}
}
finishFocus=completeCycle;
function musicPlayer() {
  let u; try{u=new URL(S.settings.musicUrl)}catch{return toast("Set a music link first.")}
  if(u.protocol!=="https:") return;
  let embed="", m=u.pathname.match(/^\/(playlist|album|track|episode|show)\/([a-zA-Z0-9]+)/);
  if(u.hostname==="open.spotify.com"&&m) embed="https://open.spotify.com/embed/"+m[1]+"/"+m[2];
  if(["youtube.com","www.youtube.com","music.youtube.com","youtu.be"].includes(u.hostname)) {
    const v=u.hostname==="youtu.be"?u.pathname.slice(1):u.searchParams.get("v"), p=u.searchParams.get("list");
    if(v&&/^[\w-]{11}$/.test(v)) embed="https://www.youtube-nocookie.com/embed/"+v;
    else if(p&&/^[\w-]+$/.test(p)) embed="https://www.youtube-nocookie.com/embed/videoseries?list="+p;
  }
  dialog("Study soundtrack",(embed?'<iframe class="music-player" title="Music player" src="'+esc(embed)+'" allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin"></iframe>':"")+
    '<a class="btn" href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer">Open music service</a>');
}
function openGame() {
  if(Number(localStorage.getItem("studyspace-reward:"+S.user.email)||0)<=Date.now()) return toast("Complete a focus block first.");
  gameScore=0;
  dialog("Quick target",'<p class="caption">Catch the target before your reward time ends.</p><p id="gameScore">Score 0</p>'+
    '<div class="game-board" id="gameBoard"><button class="game-target" data-action="game.hit" aria-label="Catch target">✦</button></div><p class="caption" id="gameTime"></p>');
  moveTarget();
  clearInterval(gameInterval);
  gameInterval=setInterval(()=>{
    const left=Math.max(0,Number(localStorage.getItem("studyspace-reward:"+S?.user.email)||0)-Date.now());
    if(!$("gameTime")||!left){clearInterval(gameInterval);if($("gameTime")){closeDialog();toast("Reward time finished.")}return}
    $("gameTime").textContent="Time remaining "+Math.ceil(left/1000)+" seconds";
  },500);
}
function moveTarget() {
  const board=$("gameBoard"),target=board?.querySelector(".game-target"); if(!target)return;
  target.style.left=Math.random()*Math.max(0,board.clientWidth-48)+"px";
  target.style.top=Math.random()*Math.max(0,board.clientHeight-48)+"px";
}
handleAction=async function(a,id="") {
  if(a==="subject.new"||a==="subject.edit") return subjectForm(id);
  if(a==="subject.delete"||a==="feed.delete") return dialog("Remove "+(a==="subject.delete"?"subject":"calendar")+"?",
    '<p class="caption">'+(a==="feed.delete"?"Imported assignments from this calendar will be removed.":"A subject can be removed when it has no records.")+'</p><div class="actions">'+
    btn("Remove","feature.confirm","close","danger",a+":"+id)+btn("Cancel","dialog.close")+'</div>');
  if(a==="feature.confirm") {
    const [kind,ident]=id.split(":"); if(await action(kind==="subject.delete"?"subject.delete":"feed.delete",{id:ident})) toast("Removed"); return;
  }
  if(a==="feed.new"||a==="feed.sync") return feedForm(id);
  if(a==="music.open") return musicPlayer();
  if(a==="game.open") return openGame();
  if(a==="game.hit"){gameScore++;if($("gameScore"))$("gameScore").textContent="Score "+gameScore;moveTarget();return}
  if(a==="focus.reset"){timer={remaining:1500,duration:1500,end:0,running:false,subject:"General",mode:"focus"};saveTimer();render();return}
  if(a==="focus.toggle"){
    if(timer.running){tick();timer.running=false}
    else {
      const cfg=S.settings.timer||{focus:25,break:5,cycles:1};
      if(timer.remaining===timer.duration && timer.mode!=="break" && !timer.planId){
        const m=Math.max(1,Math.min(120,Number($("f_focusMinutes")?.value)||cfg.focus));
        timer.duration=m*60;timer.remaining=m*60;timer.subject=$("f_focusSubject")?.value.trim()||"General";
      }
      timer.mode||="focus";timer.cycle||=1;timer.cycles||=timer.planId?1:cfg.cycles;
      timer.id||=crypto.randomUUID();timer.end=Date.now()+timer.remaining*1000;timer.running=true;
    }
    saveTimer();render();return;
  }
  return oldHandle(a,id);
};
document.addEventListener("change",async e=>{
  const t=e.target;
  if(t.dataset.statusId) {if(await action("assignment.status",{id:t.dataset.statusId,status:t.value}))toast("Status updated");return}
  if(t.id==="assignmentFilter") assignmentFilter=t.value;
  else if(t.id==="assignmentSubject") assignmentSubject=t.value;
  else if(t.id==="assignmentSort") assignmentSort=t.value;
  else return;
  if($("assignmentRows")) $("assignmentRows").innerHTML=assignmentRows();
});
document.addEventListener("input",e=>{
  if(e.target.id==="assignmentSearch"){assignmentQuery=e.target.value;$("assignmentRows").innerHTML=assignmentRows()}
});
document.addEventListener("submit",async e=>{
  const f=e.target;if(!["subjectForm","feedForm","preferencesForm"].includes(f.id))return;
  e.preventDefault();const d=Object.fromEntries(new FormData(f));
  if(f.id==="subjectForm"){if(await action("subject.save",{id:f.dataset.id||undefined,name:d.subjectName,color:d.subjectColor,goal:Number(d.subjectGoal)}))toast("Subject saved");return}
  if(f.id==="preferencesForm"){
    if(timer.running){toast("Pause your focus timer before saving preferences.");return}
    if(await action("preferences",{focus:+d.prefFocus,break:+d.prefBreak,cycles:+d.prefCycles,musicUrl:d.prefMusic,emailReminders:!!d.emailReminders}))toast("Preferences saved");
    return;
  }
  const file=$("feedFile").files[0],url=d.feedUrl?.trim()||"";
  if(!file&&!url){toast("Choose a calendar file or enter a URL.");return}
  if(file&&url){toast("Choose a file or a URL, one at a time.");return}
  if(file&&file.size>1500000){toast("Calendar exceeds 1.5 MB.");return}
  try{
    const ok=await action(f.dataset.id?"feed.sync":"feed.add",{id:f.dataset.id||undefined,subject:d.feedSubject,url,ics:file?await file.text():undefined});
    if(ok)toast("Calendar imported");
  }catch{toast("Could not read calendar file.")}
});
exportRecords=function() {
  const data={};
  for(const k of ["subjects","feeds","assignments","notes","cards","plans","sessions"]) data[k]=S[k];
  const url=URL.createObjectURL(new Blob([JSON.stringify({format:"studyspace-cloud-v2",data},null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="studyspace-backup.json";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
};
prepareImport=async function(file) {
  if(!file)return;
  try {
    if(file.size>1500000)throw Error("Backup exceeds 1.5 MB.");
    const b=JSON.parse(await file.text());
    if(!["studyspace-cloud-v2","studyspace-pages-backup-v1","studyspace-backup-v1"].includes(b.format))
      return oldPrepare(file);
    importDraft=b;
    dialog("Import study records",'<p class="caption">Merge this backup into your account. Existing records are kept. Calendar links may contain private tokens.</p>'+
      '<div class="actions">'+btn("Cancel","dialog.close")+btn("Import records","data.import","","primary")+'</div>');
  }catch(e){toast(e.message||"Invalid backup.")}
};
function deadlineReminder() {
  if(!S)return;
  const key="studyspace-reminders:"+S.user.email;
  let sent={};try{sent=JSON.parse(localStorage.getItem(key)||"{}")}catch{}
  let changed=false;
  for(const a of S.assignments) {
    if(a.done)continue;
    const left=(Date.parse(a.due)-Date.now())/3600000;
    const threshold=[3,6,12,24,48].find(n=>left>0&&left<=n);
    const mark=a.id+"|"+a.due+"|"+threshold;
    if(threshold&&!sent[mark]){sent[mark]=Date.now();changed=true;toast(a.title+" is due within "+threshold+" hours.")}
  }
  if(changed)localStorage.setItem(key,JSON.stringify(sent));
}
setInterval(deadlineReminder,60000);


// Minimal workspace presentation
(function(){
  const sheet=document.createElement('style');
  sheet.textContent=[
    ':root{color-scheme:light;--bg:#f7f8f6;--panel:#fff;--panel2:#f1f3f0;--line:#dfe4df;--text:#202923;--muted:#5d6961;--dim:#68756c;--violet:#28745e;--aqua:#176b52;--blue:#28745e;--danger:#a32937;--radius:12px;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}',
    'html,body,body{background:var(--bg);color:var(--text)}h1{font-size:clamp(30px,3vw,40px);font-weight:650;letter-spacing:-.045em}h2{font-size:19px;font-weight:650}',
    '.shell{grid-template-columns:224px minmax(0,1fr)}.sidebar{background:#fff;border-color:var(--line);backdrop-filter:none;padding:26px 14px 16px;gap:34px}',
    '.brand-mark{width:36px;height:36px;border-radius:10px;background:var(--aqua);color:#fff;box-shadow:none}.brand-name{font-size:21px;font-weight:700}.nav-label{font-size:11px;color:var(--dim)}',
    '.nav button{border-radius:8px;padding:10px 12px;color:var(--muted);font-weight:550}.nav button:hover,.nav button.active{background:#e9f2ed;color:var(--aqua);border-color:transparent;box-shadow:none}.avatar{background:#e4eee7;color:var(--aqua);border-radius:50%}',
    '.workspace{padding:0 clamp(22px,4vw,64px) 48px}.topbar{height:65px;margin-bottom:28px}.page-head{margin-bottom:22px;align-items:center}.page-head p{font-size:14px}',
    '.search-trigger,.icon-btn,.btn{background:#fff;border:1px solid var(--line);color:var(--text);border-radius:8px;box-shadow:none}.btn{padding:9px 14px;font-weight:600}.btn.primary{background:var(--aqua);color:#fff;border-color:var(--aqua);box-shadow:none}.btn:hover,.icon-btn:hover,.search-trigger:hover{background:#edf1ed}.btn.primary:hover{background:#115640}',
    '.glass,.panel,.agent-panel,.hero,.auth-intro{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);box-shadow:none;backdrop-filter:none}.panel{padding:20px}.panel-head{margin-bottom:14px;align-items:center}.eyebrow{color:var(--muted);font-size:11px}.eyebrow:before{display:none}',
    '.metrics{gap:12px}.metric{padding:17px 19px;display:flex;flex-direction:column;gap:7px}.metric span{font-size:13px;font-weight:550;color:var(--muted)}.metric strong{font-size:30px;font-weight:650}.dashboard-grid{grid-template-columns:minmax(0,1fr) minmax(250px,310px);gap:16px}.stack{gap:16px}',
    '.date-tile,.agent-orb,.metric-icon{background:#e9f2ed;color:var(--aqua);border-radius:9px;box-shadow:none}.tag,.pill{background:#edf4ef;color:var(--aqua);border-color:#d7e8dc}.overdue{background:#faedef;color:var(--danger)}.dot{box-shadow:none}',
    '.chart{height:125px;background:repeating-linear-gradient(to top,transparent 0,transparent 30px,#e4e9e4 31px,#e4e9e4 32px)}.bar{background:#70a58c;box-shadow:none}.progress{background:#e4eae5}.progress i{background:var(--aqua)}',
    'input,textarea,select{background:#fff;color:var(--text);border-color:#cfd8d0;border-radius:8px}.modal-back{background:#26332b66;backdrop-filter:none}.modal-box{background:#fff;border-color:var(--line);border-radius:14px;box-shadow:0 16px 48px #18241d22}#toast{background:#26382c;color:#fff}',
    '.auth{min-height:100vh;max-width:none;display:grid;place-items:center;padding:24px;gap:0}.auth-form{width:min(410px,100%);padding:30px}.auth-form .brand{padding:0;margin-bottom:28px}.auth-form h2{font-size:27px;margin-bottom:4px}.auth-form .text-btn{display:block;margin:12px auto 0;font-weight:600}.focus-clock{color:var(--text)}.game-board{background:var(--panel2)}.game-target{background:var(--aqua);color:#fff}',
    '@media(max-width:900px){.shell{grid-template-columns:68px minmax(0,1fr)}.sidebar{padding:20px 8px;gap:24px}.dashboard-grid{grid-template-columns:1fr}}',
    '@media(max-width:600px){.shell{display:block}.sidebar{position:fixed;top:auto;bottom:0;width:100%;height:62px;display:block;padding:5px 8px;border-top:1px solid var(--line);overflow-x:auto}.sidebar .brand,.sidebar .side-bottom{display:none}.nav{display:flex;overflow:visible;gap:4px;justify-content:flex-start}.nav button{width:auto;flex:none;flex-direction:column;gap:2px;padding:5px 9px;font-size:10px}.sidebar .nav button span{display:block}.nav .count{display:none}.workspace{padding:0 14px 84px}.topbar{height:55px;margin-bottom:20px}.page-head{align-items:flex-start;flex-direction:column}.metric{padding:12px 9px}.metric span{font-size:11px}.metric strong{font-size:23px}.panel{padding:15px}.auth-form{padding:23px}}'
  ].join('\n');
  document.head.appendChild(sheet);
})();
brand=function(){return '<div class="brand"><div class="brand-mark">'+icon('brand')+'</div><div class="brand-name">StudySpace</div></div>'};
auth=function(){root.innerHTML='<div class="auth"><section class="auth-form glass">'+brand()+'<h2>'+(authMode==='login'?'Welcome back':'Create an account')+'</h2><p class="caption">Your personal study workspace.</p><form id="authForm">'+(authMode==='register'?field('Name','name','text','','required maxlength=80 autocomplete=name'):'')+field('Email','email','email','','required autocomplete=email')+field('Password','password','password','','required minlength=10 maxlength=256 autocomplete='+(authMode==='login'?'current-password':'new-password'))+'<div id="authError" class="error" role="alert"></div><button class="btn primary" type="submit">'+(authMode==='login'?'Sign in':'Create account')+'</button></form><button class="text-btn" data-action="auth.switch">'+(authMode==='login'?'Create an account':'Back to sign in')+'</button></section></div>'};
head=function(k,title,desc,actions=''){return '<div class="page-head"><div><h1>'+esc(title)+'</h1><p>'+esc(desc)+'</p></div>'+actions+'</div>'};
metric=function(i,n,label){return '<div class="metric glass"><span>'+esc(label)+'</span><strong>'+esc(n)+'</strong></div>'};
overview=function(){
  const total=weekly().reduce((a,b)=>a+b,0),goal=S.settings.weeklyMinutes,pct=Math.min(100,Math.round(total/goal*100));
  const upcoming=S.assignments.filter(a=>!a.done).sort((a,b)=>Date.parse(a.due)-Date.parse(b.due)).slice(0,5);
  const plans=S.plans.filter(p=>!p.done).sort((a,b)=>Date.parse(a.scheduled)-Date.parse(b.scheduled)).slice(0,3);
  return head('','Overview','Your study activity and upcoming work.',btn('Add assignment','new','plus','primary','assignments'))+
    '<div class="metrics">'+metric('timer',hours(total)+'h','Focus this week')+metric('list',S.assignments.filter(a=>!a.done).length,'Open assignments')+metric('target',pct+'%','Weekly goal')+'</div>'+
    '<div class="dashboard-grid section-space"><div class="stack"><section class="panel"><div class="panel-head"><h2>Upcoming deadlines</h2>'+btn('View all','nav','','small','Assignments')+'</div>'+
    (upcoming.map(a=>row(a.title,a.subject+' · '+localDate(a.due),'<span class="tag '+dueClass(a.due)+'">'+(dueClass(a.due)?'Overdue':'Open')+'</span>',dateTile(a.due))).join('')||empty('No upcoming assignments.'))+'</section>'+
    '<section class="panel"><div class="panel-head"><div><h2>Focus activity</h2><p>Minutes studied this week</p></div></div>'+chart()+'<div class="caption section-space">Weekly target · '+total+' / '+goal+' min</div><div class="progress"><i style="width:'+pct+'%"></i></div></section></div>'+
    '<div class="stack"><section class="panel"><div class="panel-head"><h2>Focus</h2></div><p class="caption">Start a timed study session.</p><div class="actions section-space">'+btn('Open focus','nav','play','primary','Focus')+'</div></section>'+
    '<section class="panel"><div class="panel-head"><h2>Next study blocks</h2></div>'+(plans.map(p=>row(p.title,localDate(p.scheduled)+' · '+p.minutes+' min')).join('')||empty('No blocks planned.'))+btn('Open planner','nav','','small','Planner')+'</section>'+agentPanel()+'</div></div>';
};

// Render once the workspace presentation is ready.
render();
