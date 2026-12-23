import { initial, analyze, mutate, importBackup, runAgent } from "./workspace.js";
import { ensureFeatures, featureAction, calendarAction, fetchCalendar } from "./features.js";

const enc = new TextEncoder(), COOKIE = "__Host-study_session";
const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2,"0")).join("");
const unhex = s => Uint8Array.from(s.match(/../g) || [], x => parseInt(x,16));
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const digest = async s => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unhex(salt), iterations: 100000 }, key, 256));
}
function equal(a,b) {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i=0; i<a.length; i++) diff |= a.charCodeAt(i)^b.charCodeAt(i);
  return diff === 0;
}
function response(status, value, cookie) {
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" };
  if (cookie !== undefined) headers["Set-Cookie"] = COOKIE + "=" + cookie +
    "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=" + (cookie ? 1209600 : 0);
  return new Response(JSON.stringify(value), { status, headers });
}
function tokenFrom(req) {
  return (req.headers.get("Cookie") || "").split(";").map(x=>x.trim())
    .find(x=>x.startsWith(COOKIE+"="))?.slice(COOKIE.length+1) || "";
}
async function current(req, db) {
  const token = tokenFrom(req);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  return db.prepare("SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?")
    .bind(await digest(token), Date.now()).first();
}
function state(row, env) {
  return { user: { name: row.name, email: row.email }, ...ensureFeatures(JSON.parse(row.state)),
    capabilities: { email: !!(env?.MAILER && env?.MAIL_FROM && allowedEmail(env,row.email)) } };
}
function allowedEmail(env,email) {
  return String(env?.REMINDER_RECIPIENTS || "").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean).includes(email.toLowerCase());
}
async function body(req) {
  if (!(req.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json")) throw Error("JSON required.");
  const length = Number(req.headers.get("Content-Length") || 0);
  if (length > 2000000) throw Error("Request too large.");
  const reader = req.body?.getReader();
  if (!reader) throw Error("Request body required.");
  const chunks = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.byteLength;
    if (size > 2000000) { await reader.cancel(); throw Error("Request too large."); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const result = JSON.parse(new TextDecoder().decode(bytes));
  if (!result || typeof result !== "object" || Array.isArray(result)) throw Error("Invalid request.");
  return result;
}
async function authAllowed(req, db) {
  // The Cloudflare edge supplies this header. Hash it to avoid storing raw addresses.
  const key = await digest(req.headers.get("CF-Connecting-IP") || "local");
  const window = Math.floor(Date.now()/300000);
  const row = await db.prepare("INSERT INTO auth_limits(key,window,hits) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN window=excluded.window THEN hits+1 ELSE 1 END, window=excluded.window RETURNING hits")
    .bind(key,window).first();
  return row.hits <= 20;
}
async function authenticate(path, req, db, d, env) {
  if (!await authAllowed(req,db)) return response(429,{error:"Too many attempts. Try again later."});
  const email = String(d.email || "").trim().toLowerCase(), password = String(d.password || "");
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 10 || password.length > 256)
    return response(400,{error:"Use a valid email and a password of 10–256 characters."});
  let row;
  if (path === "/api/register") {
    const name = String(d.name || "").trim();
    if (!name || name.length > 80) return response(400,{error:"Enter a name of up to 80 characters."});
    const id = crypto.randomUUID(), salt = random(16), hash = await passwordHash(password,salt);
    const s = initial(d.offsetMinutes ?? 0);
    const result = await db.prepare("INSERT OR IGNORE INTO users(id,email,name,salt,password,state) VALUES(?,?,?,?,?,?)")
      .bind(id,email,name,salt,hash,JSON.stringify(s)).run();
    if (!result.meta.changes) return response(400,{error:"Account could not be created."});
    row = { id, email, name, state: JSON.stringify(s) };
  } else {
    row = await db.prepare("SELECT * FROM users WHERE email=?").bind(email).first();
    const hash = await passwordHash(password,row?.salt || "00000000000000000000000000000000");
    if (!row || !equal(hash,row.password)) return response(401,{error:"Invalid email or password."});
  }
  const token = random(32);
  await db.prepare("INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)")
    .bind(await digest(token),row.id,Date.now()+1209600000).run();
  return response(200,state(row,env),token);
}
async function save(db, row, s) {
  const r = await db.prepare("UPDATE users SET state=?,version=version+1 WHERE id=? AND version=?")
    .bind(JSON.stringify(s),row.id,row.version).run();
  return r.meta.changes === 1;
}
async function handle(req, env) {
  const url = new URL(req.url), path = url.pathname;
  if (path === "/health") return response(200,{ok:true});
  if (!path.startsWith("/api/")) return env.ASSETS.fetch(req);
  const db = env.DB;
  if (!db) return response(503,{error:"Database is not configured."});
  if (req.method === "GET" && path === "/api/state") {
    const row = await current(req,db);
    return row ? response(200,state(row,env)) : response(401,{error:"Sign in to continue."});
  }
  if (req.method !== "POST") return response(404,{error:"Not found."});
  if (req.headers.get("Origin") !== url.origin ||
      !["same-origin","none"].includes(req.headers.get("Sec-Fetch-Site") || "same-origin"))
    return response(403,{error:"Origin rejected."});
  const d = await body(req);
  if (path === "/api/register" || path === "/api/login") return authenticate(path,req,db,d,env);
  if (!["/api/logout","/api/action","/api/ask"].includes(path)) return response(404,{error:"Not found."});
  for (let attempt=0; attempt<5; attempt++) {
    const row = await current(req,db);
    if (!row) return response(401,{error:"Sign in to continue."});
    if (path === "/api/logout") {
      await db.prepare("DELETE FROM sessions WHERE token=?").bind(await digest(tokenFrom(req))).run();
      return response(200,{ok:true},"");
    }
    const s = ensureFeatures(JSON.parse(row.state));
    if (path === "/api/ask") {
      const q = String(d.question || "").trim().toLowerCase();
      if (!q || q.length > 500) throw Error("Enter a question of up to 500 characters.");
      const proposals = analyze(s); let answer;
      if (["plan","today","next","study","deadline"].some(w=>q.includes(w)))
        answer = proposals.length ? "Your next priority is "+proposals[0].title+". "+proposals[0].reason+". Review the suggestion before adding it to your plan." :
          "Your queue is clear. Add an assignment or flashcard to generate a plan.";
      else if (q.includes("card") || q.includes("review"))
        answer = s.cards.filter(x=>Date.parse(x.due)<=Date.now()).length+" flashcards are ready for review. Open Flashcards to practice.";
      else answer = "I can prioritize deadlines, suggest study blocks, and check flashcard reviews. Ask what to study next.";
      return response(200,{answer});
    }
    if (d.action==="feed.add" || d.action==="feed.sync") {
      const feed=d.action==="feed.sync" ? s.feeds.find(f=>f.id===d.id) : null;
      if (d.action==="feed.sync" && !feed) throw Error("Calendar not found.");
      const url=feed?.url || (d.action==="feed.add" ? d.url : "");
      const raw=d.ics || (url ? await fetchCalendar(url) : "");
      calendarAction(s,d,raw); runAgent(s);
    } else if (featureAction(s,d)) {
      if (d.action==="preferences" && s.settings.emailReminders && !(env.MAILER && env.MAIL_FROM && allowedEmail(env,row.email)))
        throw Error("Email delivery is not configured for this account.");
      runAgent(s);
    } else if (d.action === "import") await importBackup(s,d.backup);
    else mutate(s,d);
    if (await save(db,row,s)) return response(200,state({...row,state:JSON.stringify(s)},env));
  }
  return response(409,{error:"Your workspace changed on another device. Please try again."});
}
async function scheduled(env) {
  const db = env.DB;
  const job = await db.prepare("SELECT cursor FROM job_state WHERE name='agent'").first();
  const rows = await db.prepare("SELECT id,email,state,version FROM users WHERE id>? ORDER BY id LIMIT 50")
    .bind(job?.cursor || "").all();
  for (const row of rows.results) {
    try {
      const s = ensureFeatures(JSON.parse(row.state));
      runAgent(s); await save(db,row,s);
      if (s.settings.emailReminders && env.MAILER && env.MAIL_FROM && allowedEmail(env,row.email)) {
        for (const a of s.assignments.filter(a=>!a.done)) {
          const left=(Date.parse(a.due)-Date.now())/3600000;
          const threshold=[48,24,12,6,3].reverse().find(h=>left>0 && left<=h);
          if (!threshold) continue;
          const key=a.id+"|"+a.due+"|"+threshold;
          const claim=await db.prepare("INSERT OR IGNORE INTO reminder_claims(user_id,claim) VALUES(?,?)").bind(row.id,key).run();
          if (!claim.meta.changes) continue;
          try {
            await env.MAILER.send({from:env.MAIL_FROM,to:row.email,subject:"StudySpace deadline reminder",
              text:a.title+" is due "+a.due+". Open StudySpace to review your plan."});
          } catch {
            await db.prepare("DELETE FROM reminder_claims WHERE user_id=? AND claim=?").bind(row.id,key).run();
          }
        }
      }
    } catch { console.error("StudyPilot workspace cycle failed."); }
  }
  const cursor = rows.results.length === 50 ? rows.results.at(-1).id : "";
  await db.batch([
    db.prepare("INSERT INTO job_state(name,cursor) VALUES('agent',?) ON CONFLICT(name) DO UPDATE SET cursor=excluded.cursor").bind(cursor),
    db.prepare("DELETE FROM sessions WHERE expires<?").bind(Date.now()),
    db.prepare("DELETE FROM auth_limits WHERE window<?").bind(Math.floor(Date.now()/300000)-2)
  ]);
}
export default {
  async fetch(req, env) {
    try { return await handle(req,env); }
    catch (e) {
      if (e instanceof SyntaxError || (e instanceof Error && /^(Invalid|Check the text|Unknown|Item |Card |Suggestion |Workspace |No available|This backup|Backup |Unsupported|Enter |JSON |Request |Use a public|Subject |Move this|Calendar |Choose a valid|Too many calendar|Empty calendar|Email delivery)/.test(e.message)))
        return response(400,{error:e.message.slice(0,160)});
      console.error("StudySpace request failed.");
      return response(503,{error:"Service temporarily unavailable."});
    }
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(scheduled(env)); }
};
