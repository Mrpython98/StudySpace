const id = () => crypto.randomUUID();
const stamp = () => new Date().toISOString();
const str = (v, n, required=true) => {
  const x=String(v ?? "").trim();
  if ((required && !x) || x.length>n) throw Error("Invalid text field.");
  return x;
};
const integer = (v,a,b) => {
  const n=Number(v); if (!Number.isInteger(n)||n<a||n>b) throw Error("Invalid number."); return n;
};
export function ensureFeatures(s) {
  s.subjects ||= [];
  s.feeds ||= [];
  s.settings.timer ||= {focus:25,break:5,cycles:1};
  s.settings.musicUrl ||= "";
  s.settings.emailReminders ||= false;
  s.reminderSent ||= {};
  return s;
}
function httpsUrl(value) {
  let u; try { u=new URL(value); } catch { throw Error("Invalid URL."); }
  if (u.protocol!=="https:" || u.username || u.password || u.port ||
      !u.hostname.includes(".") || u.hostname.endsWith(".local") || u.hostname.endsWith(".internal") ||
      /^[\d.]+$/.test(u.hostname) || u.hostname.includes(":")) throw Error("Use a public HTTPS URL.");
  return u;
}
export function featureAction(s,d) {
  ensureFeatures(s);
  if (d.action==="subject.save") {
    const name=str(d.name,80), color=String(d.color||"#8165d9");
    if (!/^#[0-9a-f]{6}$/i.test(color)) throw Error("Invalid color.");
    const goal=integer(d.goal,15,10080);
    if (s.subjects.some(x=>x.name.toLowerCase()===name.toLowerCase() && x.id!==d.id)) throw Error("Subject already exists.");
    const old=d.id && s.subjects.find(x=>x.id===d.id);
    if (d.id && !old) throw Error("Item not found.");
    if (old) {
      const prev=old.name; Object.assign(old,{name,color,goal});
      for (const k of ["assignments","notes","cards","plans","sessions","feeds"])
        for (const r of s[k]) if (r.subject===prev) r.subject=name;
    } else {
      if (s.subjects.length>=100) throw Error("Subject limit reached.");
      s.subjects.push({id:id(),name,color,goal});
    }
  } else if (d.action==="subject.delete") {
    const sub=s.subjects.find(x=>x.id===d.id); if (!sub) throw Error("Item not found.");
    if (["assignments","notes","cards","plans","sessions","feeds"].some(k=>s[k].some(x=>x.subject===sub.name)))
      throw Error("Move this subject's records to another subject first.");
    s.subjects=s.subjects.filter(x=>x.id!==d.id);
  } else if (d.action==="preferences") {
    s.settings.timer={focus:integer(d.focus,1,120),break:integer(d.break,1,60),cycles:integer(d.cycles,1,8)};
    s.settings.musicUrl=d.musicUrl ? httpsUrl(str(d.musicUrl,2000)).href : "";
    s.settings.emailReminders=d.emailReminders===true;
  } else if (d.action==="assignment.status") {
    const a=s.assignments.find(x=>x.id===d.id);
    if (!a || !["open","complete","missed","late"].includes(d.status)) throw Error("Invalid assignment status.");
    a.status=d.status; a.done=d.status!=="open"; a.completedAt=a.done?stamp():null;
  } else if (d.action==="feed.delete") {
    if (!s.feeds.some(f=>f.id===d.id)) throw Error("Calendar not found.");
    s.feeds=s.feeds.filter(f=>f.id!==d.id);
    s.assignments=s.assignments.filter(a=>a.feedId!==d.id);
  } else return false;
  return true;
}
function unescapeIcal(s) {
  return s.replace(/\\([nN,;\\])/g,(_,c)=>/[nN]/.test(c)?"\n":c);
}
function calendarDate(value,key,offset) {
  const m=/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(value);
  if (!m) return null;
  const [y,mo,d,h,mi,se]=m.slice(1,7).map(x=>Number(x||0));
  const base=Date.UTC(y,mo-1,d,h,mi,se);
  if (!Number.isFinite(base)) return null;
  if (m[7]) return new Date(base).toISOString();
  const tz=/TZID="?([^;":]+)"?/i.exec(key)?.[1];
  if (!tz) return new Date(base-offset*60000).toISOString();
  try {
    const fmt=new Intl.DateTimeFormat("en-GB",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
    let t=base;
    for (let i=0;i<3;i++) {
      const p=Object.fromEntries(fmt.formatToParts(new Date(t)).map(x=>[x.type,x.value]));
      const local=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);
      const next=t+base-local; if (next===t) break; t=next;
    }
    return new Date(t).toISOString();
  } catch { throw Error("Unsupported calendar timezone: "+tz.slice(0,60)); }
}
export function parseCalendar(raw,offset=0) {
  if (typeof raw!=="string" || raw.length>1500000 || !raw.includes("BEGIN:VCALENDAR")) throw Error("Choose a valid .ics calendar under 1.5 MB.");
  const events=[], unfolded=raw.replace(/\r?\n[ \t]/g,"");
  for (const block of unfolded.split("BEGIN:VEVENT").slice(1)) {
    const props={};
    for (const line of block.split("END:VEVENT")[0].split(/\r?\n/)) {
      const colon=line.indexOf(":"); if (colon<0) continue;
      const key=line.slice(0,colon), value=line.slice(colon+1);
      props[key.split(";")[0].toUpperCase()]={key,value};
    }
    if (!props.DTSTART || !props.SUMMARY || props.STATUS?.value==="CANCELLED") continue;
    const due=calendarDate(props.DTSTART.value,props.DTSTART.key,offset); if (!due) continue;
    const title=unescapeIcal(props.SUMMARY.value).slice(0,250).trim(); if (!title) continue;
    const uid=(props.UID?.value || title+"|"+due)+(props["RECURRENCE-ID"]?"|"+props["RECURRENCE-ID"].value:"");
    events.push({uid:uid.slice(0,500),title,due});
    if (events.length>1000) throw Error("Calendar has more than 1,000 events.");
  }
  return [...new Map(events.map(e=>[e.uid,e])).values()];
}
export async function fetchCalendar(value) {
  let url=httpsUrl(value);
  // Cloudflare's global fetch blocks non-public and internal IP targets.
  for (let i=0;i<4;i++) {
    const res=await fetch(url.href,{redirect:"manual",signal:AbortSignal.timeout(12000),headers:{Accept:"text/calendar,text/plain;q=0.9"}});
    if ([301,302,303,307,308].includes(res.status)) {
      const location=res.headers.get("Location"); if (!location) throw Error("Calendar redirect failed.");
      url=httpsUrl(new URL(location,url).href); continue;
    }
    if (!res.ok) throw Error("Calendar server returned HTTP "+res.status+".");
    if (Number(res.headers.get("Content-Length")||0)>1500000) throw Error("Calendar exceeds 1.5 MB.");
    const reader=res.body?.getReader(); if (!reader) throw Error("Empty calendar.");
    const decoder=new TextDecoder(); let size=0, raw="";
    while (true) {
      const {done,value:chunk}=await reader.read(); if (done) break;
      size+=chunk.byteLength; if (size>1500000) { await reader.cancel(); throw Error("Calendar exceeds 1.5 MB."); }
      raw+=decoder.decode(chunk,{stream:true});
    }
    return raw+decoder.decode();
  }
  throw Error("Too many calendar redirects.");
}
export function calendarAction(s,d,raw) {
  ensureFeatures(s);
  let feed;
  if (d.action==="feed.add") {
    const subject=str(d.subject,80);
    const url=d.url?httpsUrl(str(d.url,2000)).href:"";
    if (url && s.feeds.some(f=>f.url===url)) throw Error("Calendar already connected.");
    feed={id:id(),subject,url,kind:url?"url":"file",synced:null};
  } else {
    feed=s.feeds.find(f=>f.id===d.id); if (!feed) throw Error("Calendar not found.");
  }
  const events=parseCalendar(raw,s.settings.offsetMinutes);
  if (d.action==="feed.add") s.feeds.push(feed);
  const existing=new Map(s.assignments.filter(a=>a.feedId===feed.id).map(a=>[a.eventUid,a]));
  const seen=new Set();
  for (const e of events) {
    seen.add(e.uid); const old=existing.get(e.uid);
    if (old) Object.assign(old,{title:e.title,due:e.due,subject:feed.subject});
    else s.assignments.push({id:id(),title:e.title,due:e.due,subject:feed.subject,minutes:30,done:false,status:"open",created:stamp(),feedId:feed.id,eventUid:e.uid});
  }
  s.assignments=s.assignments.filter(a=>a.feedId!==feed.id || seen.has(a.eventUid));
  feed.synced=stamp();
}
