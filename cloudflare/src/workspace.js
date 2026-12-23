const uid = () => crypto.randomUUID();
const iso = n => new Date(n).toISOString();
const date = v => {
  if (typeof v !== "string" || !/(Z|[+-]\d\d:\d\d)$/.test(v) || !Number.isFinite(Date.parse(v))) throw Error("Invalid date.");
  return iso(Date.parse(v));
};
const text = (v, max = 250, required = true) => {
  const s = String(v ?? "").trim();
  if ((required && !s) || s.length > max) throw Error("Check the text fields.");
  return s;
};
const num = (v, min, max) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw Error("Invalid number.");
  return n;
};
const day = (t, offset) => iso(t + offset * 60000).slice(0, 10);
export function initial(offset = 0) {
  return { assignments: [], notes: [], cards: [], plans: [], sessions: [], proposals: [],
    dismissed: [], imports: [], settings: { weeklyMinutes: 300, autoPlan: false, dailyLimit: 3,
      offsetMinutes: num(offset, -840, 840) }, agentUpdated: null };
}
export function analyze(s, t = Date.now()) {
  const candidates = [], offset = s.settings.offsetMinutes, today = day(t, offset);
  for (const a of s.assignments) {
    if (a.done || (a.status && a.status!=="open")) continue;
    const due = Date.parse(a.due), hours = (due - t) / 3600000;
    if (hours <= 168) candidates.push({ key: "assignment:" + a.id + ":" + a.due + ":" + today,
      title: "Work on " + a.title, reason: hours < 0 ? "Overdue assignment" : "Due in " + Math.max(1, Math.floor(hours)) + " hours",
      minutes: Math.min(60, Math.max(15, a.minutes)), rank: due, source: a.id, kind: "assignment" });
  }
  const dueCards = s.cards.filter(c => Date.parse(c.due) <= t).length;
  if (dueCards) candidates.push({ key: "recall:" + today, title: "Flashcard review",
    reason: dueCards + " cards ready for recall", minutes: 15, rank: t + 3600000, source: "", kind: "recall" });
  if (s.sessions.length || s.assignments.length || s.cards.length) {
    const local = new Date(t + offset * 60000), weekday = (local.getUTCDay() + 6) % 7;
    const start = Date.parse(today + "T00:00:00Z") - weekday * 86400000 - offset * 60000;
    const studied = s.sessions.filter(x => Date.parse(x.ended) >= start).reduce((n, x) => n + x.minutes, 0);
    if (studied < s.settings.weeklyMinutes) candidates.push({ key: "goal:" + iso(start + offset * 60000).slice(0, 10) + ":" + today,
      title: "Weekly goal focus block", reason: studied + " of " + s.settings.weeklyMinutes + " weekly minutes complete",
      minutes: Math.min(25, s.settings.weeklyMinutes - studied), rank: t + 86400000, source: "", kind: "goal" });
  }
  const used = new Set([...s.plans.map(p => p.key), ...s.dismissed]);
  return candidates.filter(p => !used.has(p.key)).sort((a, b) => a.rank - b.rank);
}
function accept(s, id, automatic = false, now = Date.now()) {
  const p = s.proposals.find(x => x.id === id);
  if (!p) throw Error("Suggestion is no longer available.");
  const offset = s.settings.offsetMinutes * 60000, duration = p.minutes * 60000;
  let t = Math.floor(now / 60000) * 60000 + 300000;
  const autoDay = day(t + ((new Date(t + offset).getUTCHours() >= 21) ? 86400000 : 0), offset / 60000);
  const occupied = s.plans.filter(x => !x.done).sort((a,b) => Date.parse(a.scheduled)-Date.parse(b.scheduled));
  for (let i = 0; i < 366; i++) {
    const localDay = day(t, offset / 60000);
    if (automatic && localDay > autoDay) return false;
    const start = Date.parse(localDay + "T08:00:00Z") - offset, end = start + 13 * 3600000;
    t = Math.max(t, start);
    for (const x of occupied) {
      const begin = Date.parse(x.scheduled);
      if (t < begin + x.minutes * 60000 && t + duration > begin) t = begin + x.minutes * 60000;
    }
    const count = s.plans.filter(x => day(Date.parse(x.scheduled), offset / 60000) === localDay).length;
    if (t + duration <= end && (!automatic || count < s.settings.dailyLimit)) {
      const source = s.assignments.find(a => a.id === p.source);
      s.plans.push({ id: uid(), title: p.title, subject: source?.subject || "General",
        minutes: p.minutes, scheduled: iso(t), done: false, key: p.key });
      s.proposals = s.proposals.filter(x => x.id !== id);
      return true;
    }
    t = end + 11 * 3600000;
  }
  throw Error("No available study slot in the next year.");
}
export function runAgent(s) {
  const old = new Map(s.proposals.map(p => [p.key, p.id]));
  s.proposals = analyze(s).slice(0, 20).map(p => ({ ...p, id: old.get(p.key) || uid() }));
  s.agentUpdated = iso(Date.now());
  if (s.settings.autoPlan) {
    for (const p of s.proposals.slice(0, s.settings.dailyLimit)) if (!accept(s, p.id, true)) break;
  }
}
export function mutate(s, d, deferAgent = false) {
  const action = d.action;
  if (action === "agent.run") runAgent(s);
  else if (action === "agent.accept") accept(s, d.id);
  else if (action === "agent.dismiss") {
    const p = s.proposals.find(x => x.id === d.id);
    if (!p) throw Error("Suggestion not found.");
    s.dismissed.push(p.key); s.proposals = s.proposals.filter(x => x.id !== d.id);
  } else if (action === "settings") {
    s.settings = { ...s.settings, weeklyMinutes: num(d.weeklyMinutes, 15, 10080), dailyLimit: num(d.dailyLimit, 1, 10),
      autoPlan: d.autoPlan === true, offsetMinutes: num(d.offsetMinutes, -840, 840) };
    runAgent(s);
  } else if (action === "save") {
    const k = d.kind, x = d.item || {};
    if (!["assignments", "notes", "cards", "plans"].includes(k)) throw Error("Unknown item type.");
    const existing = x.id && s[k].find(r => r.id === x.id);
    if (x.id && !existing) throw Error("Item not found.");
    const r = { ...(existing || { id: uid(), created: iso(Date.now()) }), title: text(x.title),
      subject: text(x.subject ?? "General", 80, false) || "General" };
    if (k === "assignments") {
      Object.assign(r, { due: date(x.due), minutes: num(x.minutes ?? 30, 1, 240), done: !!(x.done ?? r.done) });
      r.status ||= r.done ? "complete" : "open";
    }
    if (k === "notes") r.body = text(x.body, 30000, false);
    if (k === "cards") { r.answer = text(x.answer, 4000); r.due ||= iso(Date.now()); r.step ||= 0; }
    if (k === "plans") Object.assign(r, { scheduled: date(x.scheduled), minutes: num(x.minutes ?? 25, 1, 240), done: !!(x.done ?? r.done) });
    if (existing) Object.assign(existing, r);
    else { if (s[k].length >= 5000) throw Error("Workspace item limit reached."); s[k].push(r); }
    if (!deferAgent && (k === "assignments" || k === "cards")) runAgent(s);
  } else if (action === "delete" || action === "toggle") {
    const k = d.kind, allowed = action === "toggle" ? ["assignments", "plans"] : ["assignments", "notes", "cards", "plans"];
    if (!allowed.includes(k)) throw Error("Unknown item type.");
    const r = s[k].find(x => x.id === d.id);
    if (!r) throw Error("Item not found.");
    if (action === "delete") s[k] = s[k].filter(x => x.id !== d.id);
    else { r.done = !r.done; if (k==="assignments") r.status=r.done?"complete":"open"; }
    runAgent(s);
  } else if (action === "review") {
    const r = s.cards.find(x => x.id === d.id);
    if (!r) throw Error("Card not found.");
    r.step = d.good === true ? Math.min(5, (r.step || 0) + 1) : 0;
    r.due = iso(Date.now() + (d.good === true ? [0,1,3,7,14,30][r.step] * 86400000 : 60000));
  } else if (action === "focus.complete") {
    const id = text(d.id || uid(), 80);
    if (!s.sessions.some(x => x.id === id)) {
      s.sessions.push({ id, subject: text(d.subject || "General", 80), minutes: num(d.minutes, 1, 120), ended: iso(Date.now()) });
      const p = s.plans.find(x => x.id === d.planId); if (p) p.done = true;
    }
    runAgent(s);
  } else throw Error("Unknown action.");
}
export async function importBackup(s, backup) {
  ensureFeatures(s);
  const bytes = new TextEncoder().encode(JSON.stringify(backup));
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2,"0")).join("");
  if (s.imports.includes(hash)) throw Error("This backup has already been imported.");
  let source, sessions, legacySubjects=[], legacyFeeds=[];
  if (["studyspace-cloud-v1","studyspace-cloud-v2"].includes(backup?.format)) {
    source = backup.data || {}; sessions = source.sessions || [];
    if (backup.format==="studyspace-cloud-v2") {
      legacySubjects=source.subjects||[]; legacyFeeds=source.feeds||[];
    }
  } else if (["studyspace-backup-v1","studyspace-pages-backup-v1"].includes(backup?.format)) {
    const subjects = new Map((backup.subjects || []).map(x => [x.id, x.name]));
    legacySubjects=backup.subjects||[]; legacyFeeds=backup.feeds||[];
    source = { assignments: (backup.tasks || []).map(x => ({ title: x.title, subject: subjects.get(x.subject_id) || "General",
      due: x.due, minutes: 30, done: x.status && x.status!=="open", status:x.status||"open", oldFeed:x.feed_id, eventUid:x.uid })) };
    sessions = (backup.sessions || []).map(x => ({ subject: subjects.get(x.subject_id) || "General", minutes: x.minutes, ended: x.ended }));
  } else throw Error("Unsupported backup format.");
  const auto = s.settings.autoPlan; s.settings.autoPlan = false;
  try {
    if (!Array.isArray(legacySubjects) || legacySubjects.length>100 || !Array.isArray(legacyFeeds) || legacyFeeds.length>100)
      throw Error("Backup has too many sources.");
    for (const sub of legacySubjects) {
      if (!s.subjects.some(x=>x.name.toLowerCase()===String(sub.name).trim().toLowerCase())) {
        featureAction(s,{action:"subject.save",name:sub.name,color:sub.color||"#a997ff",
          goal:sub.goalMinutes||Math.round(Number(sub.goal||3)*(backup.format==="studyspace-cloud-v2"?1:60))});
      }
    }
    const feedMap=new Map();
    for (const f of legacyFeeds) {
      const subject=legacySubjects.find(x=>x.id===f.subject_id)?.name || f.subject;
      if (!subject) continue;
      const url=String(f.url||"");
      if (url && !url.startsWith("local:")) {
        let u; try{u=new URL(url)}catch{throw Error("Invalid calendar URL.")}
        if(u.protocol!=="https:" || u.username || u.password || u.port) throw Error("Use a public HTTPS URL.");
      }
      let target=s.feeds.find(x=>url && x.url===url);
      if (!target) {
        target={id:uid(),subject,url:url.startsWith("https:")?url:"",kind:url.startsWith("https:")?"url":"file",synced:f.synced||null};
        s.feeds.push(target);
      }
      feedMap.set(f.id,target.id);
    }
    for (const k of ["assignments", "notes", "cards", "plans"]) {
      const rows = source[k] || [];
      if (!Array.isArray(rows) || rows.length > 500) throw Error("Backup has too many items.");
      for (const row of rows) {
        const { id, ...item } = row;
        mutate(s, { action: "save", kind: k, item }, true);
        if (k==="assignments") {
          const a=s.assignments.at(-1);
          if (["open","complete","missed","late"].includes(row.status)) {a.status=row.status;a.done=row.status!=="open";}
          const feedId=feedMap.get(row.oldFeed ?? row.feedId);
          if(feedId && row.eventUid){a.feedId=feedId;a.eventUid=String(row.eventUid).slice(0,500)}
        }
        if (k === "cards" && row.due) { const c = s.cards.at(-1); c.due = date(row.due); c.step = num(row.step || 0, 0, 5); }
      }
    }
    if (!Array.isArray(sessions) || sessions.length > 5000) throw Error("Invalid sessions.");
    for (const row of sessions) s.sessions.push({ id: uid(), subject: text(row.subject || "General", 80),
      minutes: num(row.minutes, 1, 240), ended: date(row.ended) });
    s.imports.push(hash);
  } finally { s.settings.autoPlan = auto; }
  runAgent(s);
}
import { ensureFeatures, featureAction } from "./features.js";
