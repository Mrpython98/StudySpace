"use strict";
const root=document.getElementById("root"), host=document.getElementById("dialogHost");
const $=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const paths={
  brand:'<path d="M3 8 12 3l9 5-9 5-9-5Z"/><path d="M5 11v6l7 4 7-4v-6M12 13v8"/>',
  grid:'<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
  list:'<path d="M9 6h12M9 12h12M9 18h12M3 6l2 2 3-4M3 12h3M3 18h3"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  note:'<path d="M5 3h12l3 3v15H5zM8 9h9M8 13h9M8 17h6"/>',
  cards:'<rect x="6" y="6" width="15" height="15" rx="3"/><path d="M3 16V5a2 2 0 0 1 2-2h11M10 12h7M10 16h4"/>',
  timer:'<circle cx="12" cy="14" r="7"/><path d="M9 2h6M12 7V3m0 11 3-3"/>',
  spark:'<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5L12 2Z"/>',
  chart:'<path d="M3 21h18M6 17v-5m6 5V7m6 10V3"/>',
  settings:'<circle cx="12" cy="12" r="4"/><path d="m9 3 1 3h4l1-3 4 2-1 3 3 3 2-1v4l-3 1-2 3 1 3-4 2-2-3-4-1-2 2-3-3 2-3-1-4-3-1 1-4 4 1 3-2Z" transform="translate(1 0) scale(.92)"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  plus:'<path d="M12 4v16M4 12h16"/>',
  arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
  check:'<path d="m4 12 5 5L20 6"/>',
  play:'<path d="m8 4 12 8-12 8z"/>',
  pause:'<path d="M8 4v16m8-16v16"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  refresh:'<path d="M20 9a8 8 0 0 0-14-3L3 9m0-5v5h5m-4 6a8 8 0 0 0 14 3l3-3m0 5v-5h-5"/>',
  logout:'<path d="M10 4H4v16h6m5-12 5 4-5 4m5-4H9"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'
};
const icon=n=>'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">'+(paths[n]||"")+'</svg>';
const pages=[["Overview","grid"],["Assignments","list"],["Planner","calendar"],["Focus","timer"],["Notes","note"],["Flashcards","cards"],["Insights","chart"],["Settings","settings"]];
let S=null,page="Overview",authMode="login",filter="",reviewId=null,revealed=false,askAnswer="",timer={remaining:1500,duration:1500,end:0,running:false,subject:"General"},toastId,importDraft=null,dialogReturn=null,actionBusy=false,started=false;
const btn=(label,action,ico="",cls="",id="")=>'<button type="button" class="btn '+cls+'" data-action="'+action+'" data-id="'+esc(id)+'">'+(ico?icon(ico):"")+esc(label)+'</button>';
const ib=(label,action,ico,id="")=>'<button type="button" class="icon-btn" aria-label="'+esc(label)+'" title="'+esc(label)+'" data-action="'+action+'" data-id="'+esc(id)+'">'+icon(ico)+'</button>';
function toast(msg){let t=$("toast");t.textContent=msg;t.className="show";clearTimeout(toastId);toastId=setTimeout(()=>t.className="",3500)}
async function api(path,data){
  let r=await fetch(path,{method:data===undefined?"GET":"POST",credentials:"same-origin",headers:data===undefined?{}:{"Content-Type":"application/json"},body:data===undefined?undefined:JSON.stringify(data)});
  let v=await r.json();if(!r.ok){let e=Error(v.error||"Request failed");e.status=r.status;throw e}return v;
}
async function action(a,extra={}){
  if(actionBusy){toast("A workspace update is already in progress.");return false}
  actionBusy=true;
  try{S=await api("/api/action",{action:a,...extra});closeDialog();render();return true}
  catch(e){if(e.status===401){S=null;render()}toast(e.message);return false}
  finally{actionBusy=false}
}
function localDate(v){let d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}):"—"}
function dateInput(v){let d=v?new Date(v):new Date(Date.now()+86400000);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
function dayKey(d){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")}
function weekDays(){let d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-(d.getDay()+6)%7);return Array.from({length:7},(_,i)=>{let x=new Date(d);x.setDate(x.getDate()+i);return x})}
function weekly(){let days=weekDays(),keys=days.map(dayKey);return days.map(d=>S.sessions.filter(s=>dayKey(new Date(s.ended))===dayKey(d)).reduce((n,s)=>n+s.minutes,0))}
function hours(n){return (n/60).toFixed(1).replace(/\.0$/,"")}
function orbit(){return '<svg class="orbit-art" viewBox="0 0 300 230" aria-hidden="true"><defs><radialGradient id="planet" cx="28%" cy="22%"><stop stop-color="#e5ddff"/><stop offset=".35" stop-color="#ab95ff"/><stop offset=".75" stop-color="#6959db"/><stop offset="1" stop-color="#304387"/></radialGradient><linearGradient id="ring"><stop stop-color="#b4a5ff"/><stop offset="1" stop-color="#6ef2d6"/></linearGradient></defs><circle cx="162" cy="115" r="62" fill="url(#planet)"/><g fill="none" stroke="url(#ring)"><ellipse cx="162" cy="115" rx="108" ry="29" transform="rotate(-25 162 115)" stroke-width="2"/><ellipse cx="162" cy="115" rx="126" ry="43" transform="rotate(-25 162 115)" opacity=".5"/><circle cx="162" cy="115" r="82" stroke-dasharray="2 6" opacity=".5"/></g><circle cx="69" cy="151" r="5" fill="#81f4dc"/><circle cx="223" cy="46" r="4" fill="#c9beff"/><path d="m255 92 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" fill="#b0f5ea"/></svg>'}
function brand(){return '<div class="brand"><div class="brand-mark">'+icon("brand")+'</div><div><div class="brand-name">StudySpace</div><small>Intelligent workspace</small></div></div>'}
function auth(){
  root.innerHTML='<div class="auth"><section class="auth-intro glass">'+orbit()+brand()+'<div class="eyebrow">Study intelligence</div><h1>Your study command center.</h1><p>Organize coursework, plan focused sessions and review the next best action with StudyPilot.</p></section><section class="auth-form glass"><div class="eyebrow">Secure workspace</div><h2>'+(authMode==="login"?"Welcome back":"Create your workspace")+'</h2><p class="caption">Your study data is saved on the server and available across devices.</p><form id="authForm">'+
    (authMode==="register"?field("Name","name","text","","required maxlength=80 autocomplete=name"):"")+
    field("Email","email","email","","required autocomplete=email")+field("Password","password","password","","required minlength=10 maxlength=256 autocomplete="+(authMode==="login"?"current-password":"new-password"))+
    '<div id="authError" class="error" role="alert"></div><button class="btn primary" type="submit">'+(authMode==="login"?"Sign in":"Create account")+' '+icon("arrow")+'</button></form><button class="text-btn" data-action="auth.switch">'+(authMode==="login"?"New here? Create an account":"Already have an account? Sign in")+'</button></section></div>';
}
function field(label,name,type="text",value="",extra=""){return '<div class="field"><label for="f_'+name+'">'+esc(label)+'</label><input id="f_'+name+'" name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></div>'}
function area(label,name,value="",extra=""){return '<div class="field"><label for="f_'+name+'">'+esc(label)+'</label><textarea id="f_'+name+'" name="'+name+'" '+extra+'>'+esc(value)+'</textarea></div>'}
function head(k,title,desc,actionHtml=""){return '<div class="page-head"><div><div class="eyebrow">'+esc(k)+'</div><h1>'+esc(title)+'</h1><p>'+esc(desc)+'</p></div>'+actionHtml+'</div>'}
function nav(){
  let active=S.assignments.filter(a=>!a.done).length;
  return '<div class="shell"><aside class="sidebar">'+brand()+'<div><div class="nav-label">Workspace</div><nav class="nav" aria-label="Workspace">'+pages.map(([n,i])=>'<button data-action="nav" data-id="'+n+'" title="'+n+'" '+(page===n?'class="active" aria-current="page"':"")+'>'+icon(i)+'<span>'+n+'</span>'+(n==="Assignments"&&active?'<b class="count">'+active+'</b>':"")+'</button>').join("")+'</nav></div>'+
    '<div class="side-bottom"><div class="side-profile"><div class="avatar">'+esc(S.user.name.slice(0,1).toUpperCase())+'</div><div class="profile-text"><b>'+esc(S.user.name)+'</b><small>Personal workspace</small></div>'+ib("Sign out","logout","logout")+'</div></div></aside>'+
    '<div class="workspace"><header class="topbar"><div class="crumb"><span class="mobile-brand">StudySpace</span><span class="desktop-crumb">Workspace</span><span> / </span><b>'+esc(page)+'</b></div><div class="top-actions"><button class="search-trigger" data-action="search">'+icon("search")+'<span>Search workspace</span><kbd>Ctrl K</kbd></button>'+ib("Sign out","logout","logout")+'</div></header><main id="main"></main></div></div>';
}
function metric(i,n,label){return '<div class="metric glass"><div class="metric-icon">'+icon(i)+'</div><strong>'+esc(n)+'</strong><span>'+esc(label)+'</span></div>'}
function dueClass(v){return new Date(v)<new Date()?"overdue":""}
function dateTile(v){let d=new Date(v);return '<div class="date-tile"><small>'+d.toLocaleString("en",{month:"short"})+'</small><b>'+d.getDate()+'</b></div>'}
function row(title,sub,actions="",leading=""){return '<div class="row">'+leading+'<div class="grow"><b>'+esc(title)+'</b><small>'+esc(sub)+'</small></div>'+actions+'</div>'}
function empty(s){return '<div class="empty">'+esc(s)+'</div>'}
function chart(){
  let vals=weekly(),max=Math.max(60,...vals),days=weekDays();
  return '<div class="chart" role="img" aria-label="Weekly focus minutes: '+vals.join(", ")+'">'+vals.map(v=>'<div class="barcol"><div class="bar" style="height:'+Math.max(2,v/max*93)+'%" title="'+v+' minutes"></div></div>').join("")+'</div><div class="chart-labels">'+days.map(d=>'<span>'+d.toLocaleString("en",{weekday:"short"})+'</span>').join("")+'</div>';
}
function agentPanel(){
  let ps=S.proposals.slice(0,4);
  return '<section class="panel agent-panel"><div class="agent-head"><div class="agent-orb">'+icon("spark")+'</div><div><h2>StudyPilot</h2><p class="caption">Planning agent</p></div></div>'+
    '<div class="pill"><i class="dot"></i>'+ (S.settings.autoPlan?"Auto-planning on":"Approval mode")+'</div>'+
    (ps.length?ps.map(p=>'<div class="proposal"><b>'+esc(p.title)+'</b><p>'+esc(p.reason)+' · '+p.minutes+' min</p><div class="actions">'+btn("Add to plan","agent.accept","plus","small",p.id)+btn("Dismiss","agent.dismiss","","small",p.id)+'</div></div>').join(""):empty("Your queue is clear. Add a deadline or flashcard and I’ll suggest a study block."))+
    '<form id="askForm" class="agent-form"><input name="question" aria-label="Ask StudyPilot" placeholder="Ask what to study next" required maxlength="500"><button class="icon-btn" aria-label="Ask">'+icon("arrow")+'</button></form>'+
    (askAnswer?'<p class="agent-answer">'+esc(askAnswer)+'</p>':"")+
    '<div class="actions" style="margin-top:14px">'+btn("Refresh suggestions","agent.run","refresh","small")+'</div></section>';
}
function overview(){
  let vals=weekly(),total=vals.reduce((a,b)=>a+b,0),goal=S.settings.weeklyMinutes,pct=Math.min(100,Math.round(total/goal*100));
  let upcoming=S.assignments.filter(a=>!a.done).sort((a,b)=>Date.parse(a.due)-Date.parse(b.due)).slice(0,4);
  let plans=S.plans.filter(p=>!p.done).sort((a,b)=>Date.parse(a.scheduled)-Date.parse(b.scheduled)).slice(0,3);
  return head("Workspace overview","Hello, "+S.user.name.split(" ")[0]+".","Your study priorities and progress, in one place.",btn("Add assignment","new","plus","primary","assignments"))+
    '<div class="dashboard-grid"><div class="stack"><section class="hero glass"><div class="hero-copy"><div class="eyebrow">Focus studio</div><h2>'+ (plans.length?esc(plans[0].title):"Make room for focus.")+'</h2><p>'+(plans.length?"Next planned block · "+esc(localDate(plans[0].scheduled)):"Start a focused study block or let StudyPilot build your next plan.")+'</p>'+btn("Open focus studio","nav","play","primary","Focus")+'</div>'+orbit()+'</section>'+
    '<div class="metrics">'+metric("timer",hours(total)+"h","Focus this week")+metric("list",upcoming.length===4?S.assignments.filter(a=>!a.done).length:upcoming.length,"Open assignments")+metric("target",pct+"%","Weekly goal")+'</div>'+
    '<section class="panel"><div class="panel-head"><div><div class="eyebrow">Activity</div><h2>Focus rhythm</h2><p>Minutes studied each day this week</p></div><span class="tag">This week</span></div>'+chart()+
    '<div style="margin-top:18px" class="caption">Weekly target · '+total+' / '+goal+' min</div><div class="progress"><i style="width:'+pct+'%"></i></div></section>'+
    '<section class="panel"><div class="panel-head"><div><div class="eyebrow">Coursework</div><h2>Upcoming deadlines</h2></div>'+btn("View all","nav","arrow","small","Assignments")+'</div>'+
    (upcoming.map(a=>row(a.title,a.subject+" · "+localDate(a.due),'<span class="tag '+dueClass(a.due)+'">'+(dueClass(a.due)?"Overdue":"Open")+'</span>',dateTile(a.due))).join("")||empty("No assignments yet. Add one to start planning."))+'</section></div>'+
    '<div class="stack">'+agentPanel()+'<section class="panel"><div class="panel-head"><div><div class="eyebrow">Schedule</div><h2>Next blocks</h2></div></div>'+
    (plans.map(p=>row(p.title,localDate(p.scheduled)+" · "+p.minutes+" min")).join("")||empty("Accepted suggestions appear here."))+btn("Open planner","nav","calendar","small","Planner")+'</section></div></div>';
}
const kinds={Assignments:"assignments",Planner:"plans",Notes:"notes",Flashcards:"cards"};
function collection(){
  let kind=kinds[page],items=S[kind].slice(),q=filter.toLowerCase();
  if(q)items=items.filter(x=>(x.title+" "+x.subject+" "+(x.body||"")).toLowerCase().includes(q));
  if(kind==="assignments"||kind==="plans")items.sort((a,b)=>Date.parse(a.due||a.scheduled)-Date.parse(b.due||b.scheduled));
  let desc={Assignments:"Track deadlines and manage coursework.",Planner:"Your scheduled study blocks and agent suggestions.",Notes:"Capture and organize your study notes.",Flashcards:"Practice active recall with spaced repetition."}[page];
  let name={assignments:"assignment",plans:"block",notes:"note",cards:"flashcard"}[kind];
  let content=head("Study workspace",page,desc,btn("New "+name,"new","plus","primary",kind));
  if(page==="Planner")content+='<div class="dashboard-grid"><div class="stack">';
  if(page==="Flashcards"&&reviewId){
    let c=S.cards.find(x=>x.id===reviewId);
    if(c)return content+'<section class="panel review-card"><div class="eyebrow">Active recall</div><h2>'+esc(c.title)+'</h2>'+(revealed?'<p>'+esc(c.answer)+'</p><div class="actions">'+btn("Again","review.bad","","",c.id)+btn("Remembered","review.good","check","primary",c.id)+'</div>':btn("Reveal answer","review.reveal","cards","primary"))+btn("Back to cards","review.back")+'</section>';
  }
  content+='<section class="panel"><div class="toolbar"><input id="listSearch" aria-label="Filter '+page+'" placeholder="Filter by title or subject" value="'+esc(filter)+'"></div><div id="listRows">'+
    (items.map(x=>{
      let sub=x.subject+(x.due||x.scheduled?" · "+localDate(x.due||x.scheduled):"")+(x.minutes?" · "+x.minutes+" min":"");
      let actions=(kind==="plans"&&!x.done?ib("Start focus block","plan.start","play",x.id):"")+(kind==="assignments"||kind==="plans"?ib(x.done?"Reopen":"Complete","toggle","check",kind+":"+x.id):"")+
        (kind==="cards"?ib("Review","review.start","cards",x.id):"")+ib("Edit","edit","note",kind+":"+x.id)+ib("Delete","delete","close",kind+":"+x.id);
      return row((x.done?"✓ ":"")+x.title,sub,actions,kind==="assignments"?dateTile(x.due):"");
    }).join("")||empty("Nothing here yet. Create your first "+name+" to get started."))+'</div></section>';
  if(page==="Planner")content+='</div>'+agentPanel()+'</div>';
  if(page==="Flashcards"&&S.cards.length)content+='<div class="actions" style="margin-top:15px">'+btn("Review due cards","review.next","play","primary")+'</div>';
  return content;
}
function insights(){
  let vals=weekly(),total=vals.reduce((a,b)=>a+b,0),done=S.assignments.filter(a=>a.done).length;
  return head("Study analytics","Insights","A live view of your study activity.")+'<div class="stack"><div class="metrics">'+metric("timer",hours(total)+"h","This week")+metric("check",done,"Assignments completed")+metric("cards",S.cards.length,"Flashcards")+'</div><section class="panel"><div class="panel-head"><div><h2>Weekly focus activity</h2><p>Completed focus sessions</p></div></div>'+chart()+'</section><section class="panel"><h2>Recent sessions</h2>'+(S.sessions.slice().reverse().slice(0,12).map(x=>row(x.subject,x.minutes+" min · "+localDate(x.ended))).join("")||empty("Complete a focus session to see it here."))+'</section></div>';
}
function settings(){
  let s=S.settings;
  return head("Workspace controls","Settings","Control your goals and StudyPilot’s autonomy.")+'<section class="panel" style="max-width:650px"><form id="settingsForm">'+field("Weekly focus target (minutes)","weeklyMinutes","number",s.weeklyMinutes,"required min=15 max=10080")+field("Maximum automatic blocks per day","dailyLimit","number",s.dailyLimit,"required min=1 max=10")+
    '<label class="check"><input type="checkbox" name="autoPlan" '+(s.autoPlan?"checked":"")+'> Allow StudyPilot to add study blocks automatically</label><p class="caption">StudyPilot schedules blocks between 8 AM and 9 PM using this device’s timezone when settings are saved. You can remove any block in Planner.</p><div class="actions" style="margin-top:18px"><button class="btn primary" type="submit">Save settings</button>'+btn("Sign out","logout","logout")+'</div></form></section>'+
    '<section class="panel" style="max-width:650px;margin-top:18px"><div class="eyebrow">Your data</div><h2>Workspace transfer</h2><p class="caption">Export your study records or import a backup from the previous StudySpace workspace. Backups contain personal study data.</p><div class="actions" style="margin-top:14px">'+btn("Export records","data.export","note")+btn("Import backup","data.pick","plus")+'</div><input id="backupInput" type="file" accept=".json,application/json" hidden></section>';
}
function focus(){
  return head("Deep work","Focus studio","Run a timed session and record completed study time.")+
    '<section class="panel focus-panel"><div class="eyebrow">Focus timer</div><div class="focus-clock" id="clock">25:00</div><div class="progress focus-ring"><i id="clockBar"></i></div>'+
    '<div class="form-grid" style="margin-top:20px">'+field("Subject","focusSubject","text",timer.subject,"maxlength=80")+field("Minutes","focusMinutes","number",Math.ceil(timer.remaining/60),"min=1 max=120")+'</div>'+
    '<div class="actions">'+btn(timer.running?"Pause":"Start","focus.toggle",timer.running?"pause":"play","primary")+btn("Reset","focus.reset","refresh")+'</div></section>';
}
function render(){
  if(!S){auth();return}
  root.innerHTML=nav();let main=$("main");
  main.innerHTML=page==="Overview"?overview():kinds[page]?collection():page==="Focus"?focus():page==="Insights"?insights():settings();
  tick();
}
function closeDialog(){host.innerHTML="";if(dialogReturn?.isConnected)dialogReturn.focus();dialogReturn=null}
function dialog(title,body){
  if(!host.firstChild)dialogReturn=document.activeElement;
  host.innerHTML='<div class="modal-back"><section class="modal-box" role="dialog" aria-modal="true" aria-label="'+esc(title)+'"><div class="modal-head"><h2>'+esc(title)+'</h2>'+ib("Close","dialog.close","close")+'</div>'+body+'</section></div>';
  setTimeout(()=>host.querySelector("input,textarea,select,button")?.focus(),20);
}
function itemForm(kind,id=""){
  let x=S[kind].find(r=>r.id===id)||{},label={assignments:"assignment",plans:"study block",notes:"note",cards:"flashcard"}[kind];
  if(!label)return;
  let extra=kind==="assignments"?field("Deadline","due","datetime-local",dateInput(x.due),"required")+field("Estimated minutes","minutes","number",x.minutes||30,"required min=1 max=240"):
    kind==="plans"?field("Scheduled time","scheduled","datetime-local",dateInput(x.scheduled||Date.now()),"required")+field("Minutes","minutes","number",x.minutes||25,"required min=1 max=240"):
    kind==="notes"?area("Note","body",x.body||""):area("Answer","answer",x.answer||"","required");
  dialog((id?"Edit ":"New ")+label,'<form id="itemForm" data-kind="'+kind+'" data-id="'+esc(id)+'">'+field(kind==="cards"?"Question":"Title","title","text",x.title||"","required maxlength=250")+
    field("Subject","subject","text",x.subject||"General","required maxlength=80")+extra+'<div class="actions"><button class="btn primary" type="submit">Save</button>'+btn("Cancel","dialog.close")+'</div></form>');
}
function searchDialog(){
  dialog("Search workspace",'<input id="globalSearch" placeholder="Search pages and items" aria-label="Search pages and items"><div id="searchResults"></div>');
  searchResults("");
}
function searchResults(q){
  let r=$("searchResults");if(!r)return;
  let matches=pages.filter(([n])=>n.toLowerCase().includes(q.toLowerCase()));
  r.innerHTML=matches.map(([n,i])=>row(n,"Workspace page",btn("Open","nav","arrow","small",n))).join("")+
    (q?Object.entries(kinds).flatMap(([p,k])=>S[k].filter(x=>(x.title+" "+x.subject).toLowerCase().includes(q.toLowerCase())).slice(0,5).map(x=>row(x.title,p,btn("Open","nav","arrow","small",p)))).join(""):"");
}
function tick(){
  if(timer.running)timer.remaining=Math.max(0,Math.ceil((timer.end-Date.now())/1000));
  if($("clock")){$("clock").textContent=String(Math.floor(timer.remaining/60)).padStart(2,"0")+":"+String(timer.remaining%60).padStart(2,"0");$("clockBar").style.width=Math.min(100,timer.remaining/Math.max(1,timer.duration||1500)*100)+"%"}
  if(timer.running&&timer.remaining===0){
    timer.running=false;timer.pending=true;saveTimer();finishFocus();
  }
}
function timerKey(){return S?"studyspace-cloud-timer:"+S.user.email:""}
function saveTimer(){if(S)sessionStorage.setItem(timerKey(),JSON.stringify(timer))}
function restoreTimer(){
  if(!S)return;
  timer={remaining:1500,duration:1500,end:0,running:false,subject:"General"};
  try{let saved=JSON.parse(sessionStorage.getItem(timerKey())||"null");if(saved&&Number.isFinite(saved.duration)&&saved.duration>=60&&saved.duration<=7200)timer=saved}catch{}
  if(timer.pending)finishFocus();
}
let finishingFocus=false;
async function finishFocus(){
  if(finishingFocus||!S||!timer.pending)return;
  finishingFocus=true;
  try{
    let ok=await action("focus.complete",{id:timer.id,subject:timer.subject,minutes:timer.duration/60,planId:timer.planId||""});
    if(ok){timer.pending=false;timer.planId="";timer.id="";timer.remaining=timer.duration;saveTimer();toast("Focus session complete")}
  }finally{finishingFocus=false}
}
function exportRecords(){
  let data={};for(let k of ["assignments","notes","cards","plans","sessions"])data[k]=S[k];
  let url=URL.createObjectURL(new Blob([JSON.stringify({format:"studyspace-cloud-v1",data},null,2)],{type:"application/json"}));
  let a=document.createElement("a");a.href=url;a.download="studyspace-records.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
async function prepareImport(file){
  if(!file)return;
  try{
    if(file.size>1500000)throw Error("Backup exceeds 1.5 MB.");
    let raw=JSON.parse(await file.text()),b;
    if(raw.format==="studyspace-cloud-v1"){
      b={format:raw.format,data:{}};
      for(let k of ["assignments","notes","cards","plans","sessions"])b.data[k]=Array.isArray(raw.data?.[k])?raw.data[k]:[];
    }else if(raw.format==="studyspace-backup-v1"){
      b={format:raw.format,subjects:(raw.subjects||[]).map(x=>({id:x.id,name:x.name})),
        tasks:(raw.tasks||[]).map(x=>({title:x.title,subject_id:x.subject_id,due:x.due,status:x.status})),
        sessions:(raw.sessions||[]).map(x=>({subject_id:x.subject_id,minutes:x.minutes,ended:x.ended}))};
    }else if(Array.isArray(raw.notes)&&Array.isArray(raw.cards)&&Array.isArray(raw.tasks)){
      let subject=x=>typeof x.subject==="string"&&x.subject.trim()?x.subject:"General";
      b={format:"studyspace-cloud-v1",data:{
        notes:raw.notes.map(x=>({title:x.title,subject:subject(x),body:x.body||""})),
        cards:raw.cards.map(x=>({title:x.title,subject:subject(x),answer:x.back||x.answer||"",
          due:x.due?new Date(x.due).toISOString():new Date().toISOString(),step:x.step||0})),
        plans:raw.tasks.map(x=>({title:x.title,subject:subject(x),minutes:25,
          scheduled:new Date(x.date+"T09:00:00").toISOString(),done:!!x.done}))
      }};
    }else throw Error("Choose a StudySpace workspace backup.");
    importDraft=b;
    dialog("Import study records",'<p class="caption">This sends the selected study records to your signed-in workspace. Existing records are kept.</p><div class="actions">'+btn("Cancel","dialog.close")+btn("Import records","data.import","","primary")+'</div>');
  }catch(e){toast(e.message||"Invalid backup.")}
}
async function handleAction(a,id){
  if(a==="connection.retry"){start();return}
  if(a==="auth.switch"){authMode=authMode==="login"?"register":"login";auth();return}
  if(a==="dialog.close"){closeDialog();return}
  if(!S)return;
  if(a==="nav"){page=id;filter="";reviewId=null;revealed=false;closeDialog();render();window.scrollTo(0,0);return}
  if(a==="search"){searchDialog();return}
  if(a==="logout"){try{await api("/api/logout",{});S=null;timer={remaining:1500,end:0,running:false,subject:"General"};closeDialog();render()}catch(e){toast(e.message)}return}
  if(a==="data.export"){exportRecords();return}
  if(a==="data.pick"){$("backupInput")?.click();return}
  if(a==="data.import"){if(importDraft&&await action("import",{backup:importDraft})){importDraft=null;toast("Records imported")}return}
  if(a==="plan.start"){
    let p=S.plans.find(x=>x.id===id);if(!p)return;
    if(timer.running){toast("Pause or reset the current focus session first.");return}
    timer={remaining:p.minutes*60,duration:p.minutes*60,end:0,running:false,subject:p.subject||p.title,planId:p.id};
    saveTimer();page="Focus";render();return;
  }
  if(a==="new"){itemForm(id);return}
  if(a==="edit"||a==="delete"||a==="toggle"){
    let [kind,ident]=id.split(":");
    if(a==="edit"){itemForm(kind,ident);return}
    if(a==="delete"){dialog("Delete item?",'<p class="caption">This removes the item from your workspace.</p><div class="actions">'+btn("Cancel","dialog.close")+btn("Delete","delete.confirm","","danger",id)+'</div>');return}
    await action("toggle",{kind,id:ident});return;
  }
  if(a==="delete.confirm"){let [kind,ident]=id.split(":");await action("delete",{kind,id:ident});return}
  if(a==="agent.run"||a==="agent.accept"||a==="agent.dismiss"){if(await action(a,{id}))toast("StudyPilot updated");return}
  if(a==="review.start"){reviewId=id;revealed=false;render();return}
  if(a==="review.next"){let c=S.cards.find(x=>Date.parse(x.due)<=Date.now());if(c){reviewId=c.id;revealed=false;render()}else toast("No cards due right now.");return}
  if(a==="review.reveal"){revealed=true;render();return}
  if(a==="review.back"){reviewId=null;revealed=false;render();return}
  if(a==="review.good"||a==="review.bad"){reviewId=null;revealed=false;await action("review",{id,good:a==="review.good"});return}
  if(a==="focus.reset"){timer={remaining:1500,end:0,running:false,subject:"General",duration:1500};saveTimer();render();return}
  if(a==="focus.toggle"){
    if(timer.running){tick();timer.running=false}
    else{
      if(!timer.duration||timer.remaining===timer.duration){let m=Math.max(1,Math.min(120,Number($("f_focusMinutes")?.value)||25));timer.duration=m*60;timer.remaining=m*60;timer.subject=$("f_focusSubject")?.value.trim()||"General"}
      timer.id=timer.id||crypto.randomUUID();timer.end=Date.now()+timer.remaining*1000;timer.running=true;
    }saveTimer();render();
  }
}
document.addEventListener("click",e=>{
  let b=e.target.closest("[data-action]");if(b){e.preventDefault();handleAction(b.dataset.action,b.dataset.id||"")}
  else if(e.target.classList.contains("modal-back"))closeDialog();
});
document.addEventListener("input",e=>{
  if(e.target.id==="globalSearch")searchResults(e.target.value);
  if(e.target.id==="listSearch"){let pos=e.target.selectionStart;filter=e.target.value;let old=$("listSearch");let main=$("main");main.innerHTML=collection();$("listSearch").focus();$("listSearch").setSelectionRange(pos,pos)}
});
document.addEventListener("change",e=>{if(e.target.id==="backupInput")prepareImport(e.target.files[0])});
document.addEventListener("keydown",e=>{
  if(e.key==="Escape")closeDialog();
  if(e.key==="Tab"&&host.firstChild){
    let f=[...host.querySelectorAll("button,input,textarea,select,a[href]")].filter(x=>!x.disabled);
    if(f.length&&e.shiftKey&&document.activeElement===f[0]){e.preventDefault();f.at(-1).focus()}
    else if(f.length&&!e.shiftKey&&document.activeElement===f.at(-1)){e.preventDefault();f[0].focus()}
  }
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"&&S){e.preventDefault();searchDialog()}
});
document.addEventListener("submit",async e=>{
  e.preventDefault();let f=e.target,d=Object.fromEntries(new FormData(f));
  if(f.id==="authForm"){
    try{S=await api(authMode==="login"?"/api/login":"/api/register",{...d,offsetMinutes:-new Date().getTimezoneOffset()});restoreTimer();page="Overview";render()}
    catch(err){$("authError").textContent=err.message}return;
  }
  if(f.id==="itemForm"){
    let kind=f.dataset.kind,id=f.dataset.id;if(id)d.id=id;
    if(d.due)d.due=new Date(d.due).toISOString();
    if(d.scheduled)d.scheduled=new Date(d.scheduled).toISOString();
    if(d.minutes)d.minutes=Number(d.minutes);
    if(await action("save",{kind,item:d}))toast("Saved");return;
  }
  if(f.id==="settingsForm"){if(await action("settings",{weeklyMinutes:Number(d.weeklyMinutes),dailyLimit:Number(d.dailyLimit),autoPlan:!!d.autoPlan,offsetMinutes:-new Date().getTimezoneOffset()}))toast("Settings saved");return}
  if(f.id==="askForm"){try{let r=await api("/api/ask",d);askAnswer=r.answer;render()}catch(err){toast(err.message)}return}
});
async function start(){
  try{S=await api("/api/state");restoreTimer()}catch(e){
    if(e.status!==401){
      root.innerHTML='<div class="auth"><section class="auth-intro glass">'+orbit()+brand()+'<h1>Connect your workspace.</h1><p>StudySpace needs its application server to access accounts, plans and study records.</p></section><section class="auth-form glass"><h2>Server connection required</h2><p class="caption">Open the hosted StudySpace address or start the server and retry.</p><div class="actions" style="margin-top:16px">'+btn("Retry connection","connection.retry","refresh","primary")+'</div></section></div>';
      return;
    }
  }
  render();
  if(started)return;started=true;setInterval(tick,500);
  setInterval(async()=>{if(timer.pending&&S)finishFocus()},15000);
  setInterval(async()=>{if(S&&!host.firstChild){try{let fresh=await api("/api/state");S=fresh;if(page==="Overview"||page==="Planner")render()}catch(e){if(e.status===401){S=null;render()}}}},60000);
}
start();
