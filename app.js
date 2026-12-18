const icons = {
  grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  list:'<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 8h7M9 12h7M9 16h5"/>',
  timer:'<circle cx="12" cy="14" r="8"/><path d="M9 2h6M12 6v-4M12 10v4l3 2M18 7l2-2"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  settings:'<path d="M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z"/><circle cx="12" cy="12" r="3"/>',
  spark:'<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>',
  play:'<path d="m8 5 12 7-12 7z"/>',
  pause:'<path d="M8 5v14M16 5v14"/>',
  refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9a8 8 0 0 1 13-2L20 12M4 12l1.5 5a8 8 0 0 0 13-2"/>',
  check:'<path d="m4 12 5 5L20 6"/>',
  chart:'<path d="M4 20h17M7 16v-5M12 16V5M17 16V8"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  music:'<path d="M9 18V5l11-2v13M9 9l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/>',
  book:'<path d="M12 6c-3-3-7-3-10-2v14c4-1 7 0 10 3 3-3 6-4 10-3V4c-3-1-7-1-10 2zM12 6v15"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/>',
  game:'<path d="M7 8h10c3 0 4 4 5 8s-2 5-4 2l-2-2H8l-2 2c-2 3-5 2-4-2s2-8 5-8zM7 10v4M5 12h4M16 11h.1M19 13h.1"/>'
  ,search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>'
};
const ico = n => '<svg viewBox="0 0 24 24" aria-hidden="true">'+(icons[n]||'')+'</svg>';
const esc = x => String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $ = id => document.getElementById(id);
const pages=[['Overview','grid'],['Assignments','list'],['Focus timer','timer'],['Weekly goals','target'],['Settings','settings']];
let S, page='Overview', filter='All', taskQuery='', taskSubject='All', taskOrder='soon', toastTimer, gameTimer, gameUntil=0, score=0;
let timer=JSON.parse(localStorage.getItem('studyspace-timer')||'null');
function toast(msg){$('toast').textContent=msg;$('toast').classList.remove('hidden');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.add('hidden'),3500)}
async function api(path,data){
  const res=await fetch(path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const result=await res.json(); if(!res.ok)throw Error(result.error||'Request failed');
  S=result;return result;
}
async function save(path,data,msg){try{await api(path,data);closeModal();render();if(msg)toast(msg);return true}catch(e){toast(e.message);return false}}
function subject(id){return S.subjects.find(s=>s.id===Number(id))||{name:'Unassigned',color:'#888888',goal:0}}
function dot(color){return '<i class="dot" style="background:'+esc(color)+'"></i>'}
function head(kicker,title,sub,action=''){
  return '<div class="page-head"><div><div class="eyebrow">'+kicker+'</div><h1>'+title+'</h1><p class="sub">'+sub+'</p></div>'+action+'</div>';
}
function btn(label,icon,action,kind=''){return '<button type="button" class="btn '+kind+'" onclick="'+action+'">'+(icon?ico(icon):'')+label+'</button>'}
function nav(){return pages.map(([n,i])=>'<button type="button" class="nav-item '+(page===n?'active':'')+'" '+(page===n?'aria-current="page"':'')+' onclick="go(\''+n+'\')">'+ico(i)+n+'</button>').join('')}
function go(p){page=p;filter='All';taskQuery='';taskSubject='All';taskOrder='soon';render();window.scrollTo(0,0)}
function weekStart(){let d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-((d.getDay()+6)%7));return d}
function weekSessions(){let start=weekStart();let end=new Date(start);end.setDate(end.getDate()+7);return S.sessions.filter(s=>new Date(s.ended)>=start&&new Date(s.ended)<end)}
function hours(n){return (n/60).toFixed(1).replace(/\.0$/,'')}
function total(rows){return rows.reduce((a,s)=>a+Number(s.minutes),0)}
function dueText(d){let diff=(new Date(d)-Date.now())/3600000;if(diff<0)return ['Overdue','overdue'];if(diff<24)return [Math.max(1,Math.ceil(diff))+'h left',''];if(diff<48)return ['Tomorrow',''];return [Math.ceil(diff/24)+'d left','later']}
function taskRow(t,full=false){
  let d=new Date(t.due),s=subject(t.subject_id),[label,cls]=dueText(t.due);
  let early=t.status==='complete'&&t.completed_at&&(d-new Date(t.completed_at))>=48*3600000;
  let status=t.status==='open'?'<span class="due-badge '+cls+'">'+label+'</span>':'<span class="tag">'+(early?'Early completion':t.status==='late'?'Late penalty':esc(t.status))+'</span>';
  let select=full?'<select class="status-select" aria-label="Status for '+esc(t.title)+'" onchange="changeStatus('+t.id+',this.value)">'+['open','complete','missed','late'].map(v=>'<option '+(t.status===v?'selected':'')+' value="'+v+'">'+(v==='late'?'Late penalty':v[0].toUpperCase()+v.slice(1))+'</option>').join('')+'</select>':'';
  return '<div class="task-row"><div class="date-box"><small>'+d.toLocaleString('en',{month:'short'})+'</small><b>'+d.getDate()+'</b></div><div class="task-info"><strong>'+esc(t.title)+'</strong><small><span class="subject-label">'+dot(s.color)+esc(s.name)+'</span> · '+d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+'</small></div>'+status+select+'</div>';
}
function changeStatus(id,status){save('/api/task-status',{id,status},'Assignment updated')}
function dial(){
  let f=timerInfo(), pct=Math.max(0,Math.min(100,100*f.remaining/f.duration));
  return '<div class="dial-wrap"><div class="dial-ticks"></div><div class="orbit"></div><i class="orbit-dot"></i><div class="dial" style="--progress:'+pct+'%"><div class="dial-inner"><div class="dial-time" id="dialTime">'+clockText(f.remaining)+'</div><div class="dial-label" id="dialLabel">'+f.mode.toUpperCase()+'</div></div></div></div>';
}
function clockText(s){s=Math.max(0,Math.ceil(s));return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')}
function timerInfo(){
  let cfg=S.settings.timer,mode=timer?.mode||'focus',duration=(mode==='break'?cfg.break:cfg.focus)*60;
  if(timer){duration=timer.duration;return {mode,duration,remaining:timer.running?Math.max(0,(timer.end-Date.now())/1000):timer.remaining}}
  return {mode,duration,remaining:duration};
}
function hero(focusPage=false){
  let f=timerInfo(),running=!!timer?.running;
  let selected=timer?.subject||S.subjects[0]?.id||'';
  let select=focusPage?'<div class="field" style="margin-top:14px;max-width:250px"><label for="focusSubject">Study subject</label><select id="focusSubject" '+(timer?'disabled':'')+'>'+S.subjects.map(s=>'<option value="'+s.id+'" '+(s.id==selected?'selected':'')+'>'+esc(s.name)+'</option>').join('')+'</select></div>':'';
  let isBreak=f.mode==='break';
  let title=isBreak?(running?'Break in progress':'Break ready'):running?'Focus in progress':timer?'Session paused':'Make room for focus.';
  let description=isBreak?'Take a little time to rest before continuing.':running?'Your '+esc(subject(timer.subject).name)+' session is underway.':'Set aside distractions and make room for deep work.';
  return '<section class="hero"><div class="hero-copy"><div class="eyebrow"><i class="focus-dot"></i> FOCUS STUDIO</div><h2>'+title+'</h2><p>'+description+'</p>'+select+'<div class="hero-actions">'+btn(running?'Pause':isBreak?'Start break':timer?'Resume':'Start session',running?'pause':'play','toggleTimer()')+(timer?btn('Reset','refresh','resetTimer()','secondary'):focusPage?btn('Timer settings','settings','go(\'Settings\')','secondary'):btn('Customize','settings','go(\'Focus timer\')','secondary'))+'</div></div>'+dial()+'</section>';
}
function stat(icon,value,label,cls){return '<div class="stat"><div class="stat-icon '+cls+'">'+ico(icon)+'</div><div><strong>'+value+'</strong><small>'+label+'</small></div></div>'}
function chart(){
  let start=weekStart(), rows=weekSessions(), days=Array.from({length:7},(_,i)=>{let d=new Date(start);d.setDate(d.getDate()+i);return d});
  if(!rows.length)return '<div class="chart-empty"><div class="empty-icon">'+ico('chart')+'</div><strong>No study sessions yet</strong><span>Completed focus blocks will appear here.</span></div><div class="bar-labels">'+days.map(d=>'<span>'+d.toLocaleString('en',{weekday:'short'})+'</span>').join('')+'</div>';
  let vals=days.map(d=>S.subjects.map(s=>total(rows.filter(r=>r.subject_id===s.id&&new Date(r.ended).toDateString()===d.toDateString()))));
  let max=Math.max(60,...vals.map(v=>v.reduce((a,b)=>a+b,0)));
  return '<div class="chart">'+vals.map((v,i)=>'<div class="bar-col" title="'+days[i].toLocaleDateString()+' · '+hours(v.reduce((a,b)=>a+b,0))+' hours"><div class="bar" style="height:'+Math.max(2,v.reduce((a,b)=>a+b,0)/max*92)+'%">'+v.map((n,j)=>'<span style="height:'+(n/Math.max(1,v.reduce((a,b)=>a+b,0))*100)+'%;background:'+esc(S.subjects[j].color)+'"></span>').join('')+'</div></div>').join('')+'</div><div class="bar-labels">'+days.map(d=>'<span>'+d.toLocaleString('en',{weekday:'short'})+'</span>').join('')+'</div><div class="legend">'+S.subjects.map(s=>'<span>'+dot(s.color)+esc(s.name)+'</span>').join('')+'</div>';
}
function goalRows(){
  let rows=weekSessions();
  return S.subjects.map(s=>{let n=total(rows.filter(r=>r.subject_id===s.id));return '<div class="goal-row"><div class="goal-title"><span class="subject-label">'+dot(s.color)+esc(s.name)+'</span><b>'+hours(n)+' / '+s.goal+'h</b></div><div class="track"><div class="fill" style="width:'+Math.min(100,n/(s.goal*60)*100)+'%;background:'+esc(s.color)+'"></div></div></div>'}).join('')||'<p class="empty">Add a subject to set a goal.</p>';
}
function overview(){
  let rows=weekSessions(),open=S.tasks.filter(t=>t.status==='open'&&new Date(t.due)>=new Date()).sort((a,b)=>new Date(a.due)-new Date(b.due));
  let done=S.tasks.filter(t=>t.status==='complete').length;
  return head('STUDENT DASHBOARD','Study overview','Your study activity and upcoming deadlines at a glance.',S.subjects.length?'':btn('Add first subject','plus','subjectModal()'))+
    '<div class="dashboard-top">'+hero()+momentumPanel()+'</div><div class="stats">'+stat('timer',hours(total(rows))+'h','Studied this week','')+stat('calendar',open.length,'Upcoming assignments','blue')+stat('check',done,'Assignments completed','orange')+'</div>'+
    '<div class="grid2"><section class="card"><div class="card-head"><div><div class="section-kicker">INSIGHTS</div><h2>Study activity</h2><p>Time spent by subject</p></div><span class="tag">This week</span></div>'+chart()+'</section>'+
    '<section class="card"><div class="card-head"><div><div class="section-kicker">COURSEWORK</div><h2>Upcoming deadlines</h2><p>Next assignments due</p></div>'+btn('View all','arrow','go(\'Assignments\')','ghost')+'</div><div class="task-list">'+(open.slice(0,4).map(t=>taskRow(t)).join('')||'<div class="panel-empty"><div class="empty-icon">'+ico('calendar')+'</div><strong>No deadlines yet</strong><span>Import a course calendar to get started.</span>'+btn('Import calendar','plus','feedModal()','ghost')+'</div>')+'</div></section></div>'+
    '<section class="card section-gap"><div class="card-head"><div><h2>Weekly targets</h2><p>Progress toward your subject goals</p></div>'+btn('Edit goals','target','go(\'Weekly goals\')','ghost')+'</div>'+goalRows()+'</section>';
}
function momentumPanel(){
  let rows=weekSessions(),goal=S.subjects.reduce((n,s)=>n+s.goal*60,0);
  let achieved=S.subjects.reduce((n,s)=>n+Math.min(s.goal*60,total(rows.filter(r=>r.subject_id===s.id))),0);
  let pct=goal?Math.round(100*achieved/goal):0;
  return '<section class="momentum"><div class="momentum-head"><span class="section-kicker">WEEKLY PLAN</span>'+ico('target')+'</div><div class="momentum-body"><div class="momentum-ring" style="--pct:'+pct+'%"><div>'+pct+'<small>%</small></div></div><div><h2>Goal progress</h2><p>'+(goal?hours(achieved)+'h of '+hours(goal)+'h reached':'Set targets for your subjects')+'</p></div></div><div class="momentum-foot">'+btn(goal?'View goals':'Set weekly goals','arrow','go(\'Weekly goals\')','ghost')+'</div></section>';
}
function assignments(){
  let list=filteredTasks();
  return head('COURSEWORK','Assignments','Import course calendars and track assignment status.',btn('Import calendar','plus','feedModal()'))+
    '<div class="toolbar">'+['All','open','Overdue','complete','missed','late'].map(v=>'<button type="button" class="chip '+(v===filter?'active':'')+'" onclick="setFilter(\''+v+'\')">'+v[0].toUpperCase()+v.slice(1)+'</button>').join('')+'</div>'+
    '<section class="card full-list"><div class="card-head"><div><h2>Assignment list</h2><p>Search, filter, and update your coursework.</p></div><span class="tag" id="taskCount">'+list.length+' items</span></div>'+
    '<div class="task-tools"><label class="search-box">'+ico('search')+'<input id="taskSearch" type="search" placeholder="Search assignments" value="'+esc(taskQuery)+'" oninput="setTaskQuery(this.value)"></label>'+
    '<select class="status-select" aria-label="Filter by subject" onchange="setTaskSubject(this.value)"><option value="All">All subjects</option>'+S.subjects.map(s=>'<option value="'+s.id+'" '+(String(s.id)===taskSubject?'selected':'')+'>'+esc(s.name)+'</option>').join('')+'</select>'+
    '<select class="status-select" aria-label="Sort assignments" onchange="setTaskOrder(this.value)"><option value="soon" '+(taskOrder==='soon'?'selected':'')+'>Due soon</option><option value="latest" '+(taskOrder==='latest'?'selected':'')+'>Due latest</option></select></div>'+
    '<div id="taskResults">'+taskResults(list)+'</div></section>'+
    '<section class="card section-gap"><div class="card-head"><div><h2>Calendar sources</h2><p>Refresh feeds to pick up additions and removals.</p></div>'+btn('Add source','plus','feedModal()','secondary')+'</div>'+
    (S.feeds.map(f=>'<div class="feed-row"><div><b>'+esc(subject(f.subject_id).name)+'</b><br><small>Last synced '+(f.synced?new Date(f.synced).toLocaleString():'never')+'</small></div><div class="row-actions">'+btn('Sync','refresh','syncFeed('+f.id+')','secondary')+btn('Remove','','removeFeed('+f.id+')','danger')+'</div></div>').join('')||'<p class="empty">No calendars connected yet.</p>')+'</section>';
}
function filteredTasks(){
  let q=taskQuery.trim().toLowerCase();
  return S.tasks.filter(t=>(filter==='All'||(filter==='Overdue'?t.status==='open'&&new Date(t.due)<new Date():t.status===filter))&&
    (taskSubject==='All'||String(t.subject_id)===taskSubject)&&(!q||(t.title+' '+subject(t.subject_id).name).toLowerCase().includes(q)))
    .sort((a,b)=>(new Date(a.due)-new Date(b.due))*(taskOrder==='latest'?-1:1));
}
function taskResults(list){return list.map(t=>taskRow(t,true)).join('')||'<p class="empty">No assignments match this view.</p>'}
function refreshTasks(){let list=filteredTasks();$('taskCount').textContent=list.length+' items';$('taskResults').innerHTML=taskResults(list)}
function setTaskQuery(v){taskQuery=v;refreshTasks()}
function setTaskSubject(v){taskSubject=v;refreshTasks()}
function setTaskOrder(v){taskOrder=v;refreshTasks()}
function setFilter(v){filter=v;render()}
function focusPage(){
  let music=S.settings.music;
  return '<div class="focus-page">'+head('DEEP WORK','Focus timer','Choose a subject, then start a timed study session.')+hero(true)+
    '<section class="card"><div class="card-head"><div><h2>Study soundtrack</h2><p>Open your preferred music service in a new tab.</p></div><div class="stat-icon">'+ico('music')+'</div></div>'+
    (music?btn('Open music player','music','openMusic()'):btn('Set music link','music','go(\'Settings\')','secondary'))+'</section>'+
    '<section class="card section-gap"><div class="card-head"><div><h2>Reward game</h2><p>Complete a focus session to unlock five minutes of play.</p></div>'+btn('Play game','game','openGame()',gameUntil>Date.now()?'':'secondary')+'</div><p class="hint">'+(gameUntil>Date.now()?'Reward available until '+new Date(gameUntil).toLocaleTimeString():'Complete a focus session to unlock your reward.')+'</p></section>'+
    '<section class="card section-gap"><div class="card-head"><div><h2>Recent sessions</h2><p>Your completed focus blocks</p></div></div>'+
    (S.sessions.slice(0,8).map(r=>'<div class="feed-row"><span class="subject-label">'+dot(subject(r.subject_id).color)+esc(subject(r.subject_id).name)+'</span><small>'+r.minutes+' min · '+new Date(r.ended).toLocaleDateString()+'</small></div>').join('')||'<p class="empty">No sessions yet.</p>')+'</section></div>';
}
function goals(){
  return head('STUDY PLAN','Weekly goals','Set a weekly study target for each subject.',btn('Add subject','plus','subjectModal()'))+
    '<section class="card"><div class="card-head"><div><h2>Target progress</h2><p>Week beginning '+weekStart().toLocaleDateString()+'</p></div></div>'+goalRows()+'</section>'+
    '<section class="card section-gap"><div class="card-head"><div><h2>Subjects</h2><p>Manage names, colors, and weekly hours.</p></div></div>'+
    S.subjects.map(s=>'<div class="feed-row"><span class="subject-label">'+dot(s.color)+'<b>'+esc(s.name)+'</b> · '+s.goal+'h / week</span>'+btn('Edit','','subjectModal('+s.id+')','secondary')+'</div>').join('')+'</section>';
}
function field(label,id,value='',type='text',extra=''){return '<div class="field"><label for="'+id+'">'+label+'</label><input id="'+id+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></div>'}
function settings(){
  let t=S.settings.timer,m=S.settings.smtp||{};
  return head('WORKSPACE','Settings','Configure study sessions, music, and deadline emails.')+
    '<form onsubmit="saveSettings(event)"><section class="card settings-card"><h2>Focus timer</h2><p class="sub">Set the length and number of focus cycles.</p><div class="form-grid">'+
    field('Focus minutes','cfgFocus',t.focus,'number','min="1" max="120" required')+field('Break minutes','cfgBreak',t.break,'number','min="1" max="60" required')+field('Focus cycles','cfgCycles',t.cycles,'number','min="1" max="8" required')+'</div></section>'+
    '<section class="card settings-card"><h2>Music link</h2><p class="sub">Paste a playlist or music app URL to open during study.</p>'+field('Playlist URL','cfgMusic',S.settings.music,'url','placeholder="https://…"')+'</section>'+
    '<section class="card settings-card"><h2>Email reminders</h2><p class="sub">Send reminders 48, 24, 12, 6, and 3 hours before imported deadlines while the server is running.</p>'+
    '<div class="card gmail-setup"><h3>Gmail setup</h3><p class="hint">Enable 2-Step Verification in your Google Account, then create an <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">app password</a>. Enter your Gmail address below and apply the preset.</p>'+
    field('Gmail address','gmailAddress',m.user||'','email','placeholder="you@gmail.com"')+
    btn('Apply Gmail settings','','applyGmail()','secondary')+'</div>'+
    '<div class="form-grid">'+field('SMTP host','smtpHost',m.host,'text','placeholder="smtp.example.com"')+field('SMTP port','smtpPort',m.port||587,'number','min="1" max="65535"')+
    field('SMTP username','smtpUser',m.user)+field('From address','smtpFrom',m.from,'email')+field('Recipient email','smtpTo',m.to,'email')+'</div>'+
    field('SMTP password','smtpPassword','','password','autocomplete="new-password" placeholder="'+(S.smtpPasswordConfigured?'Configured · leave blank to keep':'Enter app password')+'"')+
    '<p class="hint">The password stays in server memory until restart. Port 465 uses TLS, other ports use STARTTLS.</p>'+
    '<label class="checkbox"><input id="emailEnabled" type="checkbox" '+(S.settings.emailEnabled?'checked':'')+'> Enable email delivery</label></section>'+
    '<div class="row-actions"><button class="btn" type="submit">'+ico('check')+' Save settings</button>'+btn('Send test email','','testEmail()','secondary')+'</div></form>'+
    '<section class="card section-gap"><h2>Delivery activity</h2>'+(S.logs||[]).map(l=>'<div class="feed-row"><span>'+esc(l.message)+'</span><small>'+new Date(l.at).toLocaleString()+'</small></div>').join('')+'</section>'+backupPanel();
}
function saveSettings(e){e.preventDefault();if(timer){toast('Reset the active timer before changing settings.');return}
  save('/api/settings',{timer:{focus:+$('cfgFocus').value,break:+$('cfgBreak').value,cycles:+$('cfgCycles').value},music:$('cfgMusic').value,emailEnabled:$('emailEnabled').checked,smtpPassword:$('smtpPassword').value,smtp:{host:$('smtpHost').value,port:$('smtpPort').value,user:$('smtpUser').value,from:$('smtpFrom').value,to:$('smtpTo').value}},'Settings saved');
}
function applyGmail(){
  let address=$('gmailAddress').value.trim();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)){toast('Enter your Gmail address first.');return}
  $('smtpHost').value='smtp.gmail.com';$('smtpPort').value='587';$('smtpUser').value=address;
  $('smtpFrom').value=address;if(!$('smtpTo').value)$('smtpTo').value=address;
  $('emailEnabled').checked=true;toast('Gmail settings filled. Enter your app password and save.');
}
function render(){
  $('nav').innerHTML=nav();if($('crumb'))$('crumb').textContent=page;
  $('content').innerHTML=({'Overview':overview,'Assignments':assignments,'Focus timer':focusPage,'Weekly goals':goals,'Settings':settings}[page])();
  updateDial();
}
function modal(html){$('modalContent').innerHTML=html;$('modal').classList.remove('hidden');setTimeout(()=>$('modalContent').querySelector('input,select,button')?.focus(),20)}
function closeModal(){$('modal').classList.add('hidden');clearInterval(gameTimer)}
let commandItems=[];
function openCommand(){
  if(!S)return;
  modal('<h2>Search workspace</h2><p class="sub">Find a page, assignment, or quick action.</p><label class="search-box command-search">'+ico('search')+'<input id="commandInput" type="search" placeholder="Search StudySpace" autocomplete="off" oninput="commandResults(this.value)" onkeydown="commandKey(event)"></label><div class="command-results" id="commandResults"></div>');
  commandResults('');
}
function commandResults(query){
  let actions=[
    ...pages.map(([name,icon])=>({name,icon,detail:'Page',run:()=>go(name)})),
    {name:'Add subject',icon:'plus',detail:'Action',run:()=>subjectModal()},
    {name:'Import calendar',icon:'calendar',detail:'Action',run:()=>feedModal()},
    {name:'Start focus timer',icon:'timer',detail:'Action',run:()=>go('Focus timer')},
    ...S.tasks.map(t=>({name:t.title,icon:'list',detail:subject(t.subject_id).name,run:()=>{go('Assignments');taskQuery=t.title;render()}}))
  ];
  let q=query.trim().toLowerCase();
  commandItems=actions.filter(a=>(a.name+' '+a.detail).toLowerCase().includes(q)).slice(0,12);
  $('commandResults').innerHTML=commandItems.map((a,i)=>'<button type="button" class="command-result" onclick="commandChoose('+i+')">'+ico(a.icon)+'<span>'+esc(a.name)+'</span><small>'+esc(a.detail)+'</small></button>').join('')||'<p class="empty">No results found.</p>';
}
function commandChoose(i){let item=commandItems[i];if(!item)return;closeModal();item.run()}
function commandKey(e){if(e.key==='Enter'&&commandItems.length){e.preventDefault();commandChoose(0)}}
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openCommand()}});
$('closeModal').onclick=closeModal;
$('modal').addEventListener('click',e=>{if(e.target===$('modal'))closeModal()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal()});
function subjectModal(id){
  let s=id?subject(id):{name:'',color:'#8165d9',goal:3};
  modal('<h2>'+(id?'Edit subject':'Add subject')+'</h2><p class="sub">Set a name, color, and weekly study goal.</p><form onsubmit="submitSubject(event,'+(id||0)+')">'+
    field('Subject name','subjectName',s.name,'text','required maxlength="80"')+field('Color','subjectColor',s.color,'color')+field('Weekly goal (hours)','subjectGoal',s.goal,'number','min="0.5" max="168" step="0.5" required')+
    '<button class="btn" type="submit">Save subject</button></form>');
}
function submitSubject(e,id){e.preventDefault();save('/api/subjects',{id,name:$('subjectName').value,color:$('subjectColor').value,goal:+$('subjectGoal').value},'Subject saved')}
function feedModal(){if(!S.subjects.length){toast('Add a subject before importing a calendar.');subjectModal();return}modal('<h2>Import calendar</h2><p class="sub">Choose an .ics file or paste a public iCal URL. The link is saved locally.</p><form onsubmit="submitFeed(event)">'+
  '<div class="field"><label for="feedFile">Calendar file</label><input id="feedFile" type="file" accept=".ics,text/calendar"></div>'+
  field('iCal URL','feedUrl','','text','required placeholder="https://…/calendar.ics"')+
  '<div class="field"><label for="feedSubject">Subject</label><select id="feedSubject">'+S.subjects.map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join('')+'</select></div><button class="btn" type="submit">Import assignments</button></form>')}
async function submitFeed(e){e.preventDefault();let file=$('feedFile').files[0],url=$('feedUrl').value.trim();if(!file&&!url){toast('Choose a file or enter a URL.');return}if(file&&file.size>5000000){toast('Calendar exceeds 5 MB.');return}try{let ics=file?await file.text():'';toast('Importing calendar…');await save('/api/feeds',{url,ics,subject_id:+$('feedSubject').value},'Calendar imported')}catch{toast('Could not read calendar.')}}
function syncFeed(id){if(S.feeds.find(f=>f.id===id)?.kind==='file'){updateCalendarModal(id);return}toast('Syncing calendar…');save('/api/sync',{id},'Calendar synced')}
function updateCalendarModal(id){modal('<h2>Update calendar</h2><p class="sub">Choose the latest .ics file to update this source.</p><form onsubmit="updateCalendarFile(event,'+id+')"><div class="field"><label for="updatedFile">Calendar file</label><input id="updatedFile" type="file" accept=".ics,text/calendar" required></div><button class="btn" type="submit">Sync calendar</button></form>')}
async function updateCalendarFile(e,id){e.preventDefault();let f=$('updatedFile').files[0];if(f.size>5000000){toast('Calendar exceeds 5 MB.');return}try{await save('/api/sync',{id,ics:await f.text()},'Calendar synced')}catch{toast('Could not read calendar.')}}
function testEmail(){save('/api/test-email',{},'Test email sent.')}
function openMusic(){
  let url;
  try{url=new URL(S.settings.music)}catch{toast('Set a music link first.');return}
  if(!['https:','http:'].includes(url.protocol))return;
  let embed='';
  if(url.hostname==='open.spotify.com'){
    let m=url.pathname.match(/\/(playlist|album|track|episode|show)\/([a-zA-Z0-9]+)/);
    if(m)embed='https://open.spotify.com/embed/'+m[1]+'/'+m[2];
  }
  if(['youtube.com','www.youtube.com','music.youtube.com','youtu.be'].includes(url.hostname)){
    let id=url.hostname==='youtu.be'?url.pathname.slice(1):url.searchParams.get('v');
    let list=url.searchParams.get('list');
    if(id&&/^[\w-]{11}$/.test(id))embed='https://www.youtube-nocookie.com/embed/'+id;
    else if(list&&/^[\w-]+$/.test(list))embed='https://www.youtube-nocookie.com/embed/videoseries?list='+list;
  }
  modal('<h2>Study soundtrack</h2><p class="sub">Keep this player open while listening.</p>'+
    (embed?'<iframe class="music-player" src="'+esc(embed)+'" title="Music player" allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin"></iframe>':'')+
    '<a class="btn secondary" href="'+esc(url.href)+'" target="_blank" rel="noopener noreferrer">'+ico('music')+' Open music service</a>');
}
function backupPanel(){return '<section class="card section-gap"><h2>Workspace backup</h2><p class="sub">Export your subjects, calendars, assignments and sessions. Restore merges records into this workspace. Backups may contain private calendar links.</p><div class="row-actions section-gap">'+btn('Export backup','','exportBackup()','secondary')+btn('Restore backup','','chooseBackup()','secondary')+'</div><input class="hidden" type="file" id="backupFile" accept=".json,application/json" onchange="restoreBackup(event)"></section>'}
async function getBackup(){let r=await fetch('/api/backup');if(!r.ok)throw Error('Export failed.');return r.json()}
async function exportBackup(){try{let b=await getBackup(),url=URL.createObjectURL(new Blob([JSON.stringify(b,null,2)],{type:'application/json'}));let a=document.createElement('a');a.href=url;a.download='studyspace-backup-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Backup exported.')}catch(e){toast(e.message)}}
function chooseBackup(){$('backupFile').click()}
async function restoreBackup(e){let f=e.target.files[0];if(!f)return;try{if(f.size>9000000)throw Error('Backup exceeds 9 MB.');let b=JSON.parse(await f.text());if(b.format!=='studyspace-backup-v1')throw Error('Choose a StudySpace backup.');await save('/api/restore',b,'Backup merged.')}catch(e){toast(e.message)}finally{if($('backupFile'))$('backupFile').value=''}}
function confirmModal(title,desc,action){modal('<h2>'+title+'</h2><p class="sub">'+desc+'</p><div class="row-actions">'+btn('Confirm','check',action,'danger')+btn('Cancel','','closeModal()','secondary')+'</div>')}
function removeFeed(id){confirmModal('Remove calendar?','Its imported assignments will also be removed.','save(\'/api/feed-delete\',{id:'+id+'},\'Calendar removed\')')}
function clearDemo(){confirmModal('Remove sample data?','Example assignments and sessions will be removed.','save(\'/api/clear-demo\',{},\'Sample data removed\')')}

let finishing=false;
gameUntil=Number(localStorage.getItem('studyspace-reward')||0);
function persistTimer(){if(timer)localStorage.setItem('studyspace-timer',JSON.stringify(timer));else localStorage.removeItem('studyspace-timer')}
function toggleTimer(){
  if(!timer){
    if(page!=='Focus timer'){go('Focus timer');return}
    const cfg=S.settings.timer,subjectId=Number($('focusSubject')?.value||S.subjects[0]?.id);
    if(!subjectId){toast('Add a subject first.');return}
    timer={mode:'focus',subject:subjectId,cycle:1,duration:cfg.focus*60,remaining:cfg.focus*60,running:false,id:crypto.randomUUID()};
  }
  if(timer.running){timer.remaining=timerInfo().remaining;timer.running=false}
  else{timer.end=Date.now()+timer.remaining*1000;timer.running=true}
  persistTimer();render();
}
function resetTimer(){timer=null;persistTimer();render();toast('Timer reset')}
async function finishTimer(){
  if(!timer||!timer.running||finishing)return;
  finishing=true;
  const current={...timer};
  try{
    if(current.mode==='focus'){
      await api('/api/sessions',{id:current.id,subject_id:current.subject,minutes:current.duration/60,ended:new Date(current.end).toISOString()});
      gameUntil=current.end+5*60*1000;localStorage.setItem('studyspace-reward',String(gameUntil));
      const duration=S.settings.timer.break*60;
      timer={mode:'break',subject:current.subject,cycle:current.cycle,duration,remaining:duration,running:false,id:crypto.randomUUID()};
      toast(gameUntil>Date.now()?'Focus complete! Your five-minute game is unlocked.':'Focus session recorded.');
    }else if(current.cycle<S.settings.timer.cycles){
      const duration=S.settings.timer.focus*60;
      timer={mode:'focus',subject:current.subject,cycle:current.cycle+1,duration,remaining:duration,running:false,id:crypto.randomUUID()};
      toast('Break complete. Ready for the next focus cycle.');
    }else{
      timer=null;toast('Study cycle complete.');
    }
    persistTimer();render();
  }catch(e){toast('Could not save your session. Retrying shortly.')}
  finally{finishing=false}
}
function updateDial(){
  if(!S)return;
  const f=timerInfo();
  if($('dialTime'))$('dialTime').textContent=clockText(f.remaining);
  if($('dialLabel'))$('dialLabel').textContent=f.mode.toUpperCase();
  const dialEl=document.querySelector('.dial');
  if(dialEl)dialEl.style.setProperty('--progress',Math.max(0,Math.min(100,100*f.remaining/f.duration))+'%');
  if(timer?.running&&f.remaining<=0)finishTimer();
}
function openGame(){
  if(gameUntil<=Date.now()){toast('Complete a focus session to unlock the game.');return}
  score=0;
  modal('<h2>Quick target</h2><p class="sub">Catch the moving target as many times as you can before your reward ends.</p><div class="game-score" id="gameScore">Score 0</div><div class="game-board" id="gameBoard"><button class="reward-target" id="targetButton" aria-label="Catch target">'+ico('spark')+'</button></div><p class="hint" id="gameRemaining"></p>');
  const move=()=>{
    const b=$('gameBoard'),t=$('targetButton');if(!b||!t)return;
    t.style.left=Math.floor(Math.random()*Math.max(0,b.clientWidth-48))+'px';
    t.style.top=Math.floor(Math.random()*Math.max(0,b.clientHeight-48))+'px';
  };
  $('targetButton').onclick=()=>{if(Date.now()>=gameUntil){closeModal();render();return}score++;$('gameScore').textContent='Score '+score;move()};
  const tick=()=>{let left=Math.max(0,(gameUntil-Date.now())/1000);if($('gameRemaining'))$('gameRemaining').textContent='Time remaining '+clockText(left);if(!left){closeModal();render();toast('Reward time finished.')}};
  move();tick();gameTimer=setInterval(tick,500);
}
async function start(){
  $('today').textContent=new Date().toLocaleDateString('en',{weekday:'short',month:'short',day:'numeric'});
  try{await api('/api/state');render();setInterval(updateDial,250)}
  catch(e){$('content').innerHTML='<h1>Workspace unavailable</h1><p class="sub">Start the StudySpace server and refresh this page.</p>'}
}
start();
