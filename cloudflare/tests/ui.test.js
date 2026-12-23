import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { initial } from "../src/workspace.js";
import { ensureFeatures } from "../src/features.js";

test("all workspace pages render with restored features", async()=>{
  const elements=new Map(), storage=new Map();
  const element=id=>{
    if(!elements.has(id))elements.set(id,{innerHTML:"",textContent:"",style:{},querySelector:()=>null});
    return elements.get(id);
  };
  const ctx=vm.createContext({
    document:{getElementById:element,addEventListener:()=>{},activeElement:{}},
    window:{scrollTo:()=>{}},console,crypto,Date,URL,Blob,TextEncoder,
    localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},
    sessionStorage:{getItem:()=>null,setItem:()=>{}},
    setInterval:()=>0,setTimeout:()=>0,clearInterval:()=>{},clearTimeout:()=>{},
    fetch:async()=>({ok:false,status:401,json:async()=>({error:"Sign in"})}),
    fixture:{...ensureFeatures(initial()),user:{name:"Student",email:"student@example.com"},capabilities:{email:false}}
  });
  for(const name of ["app.js","features.js"]) vm.runInContext(readFileSync(new URL("../public/"+name,import.meta.url),"utf8"),ctx);
  await new Promise(resolve=>setImmediate(resolve));
  vm.runInContext("S=fixture",ctx);
  for(const page of ["Overview","Assignments","Calendars","Weekly goals","Planner","Focus","Notes","Flashcards","Insights","Settings"]) {
    vm.runInContext("page="+JSON.stringify(page)+";render()",ctx);
    assert.ok(element("main").innerHTML.includes("<h1>"),page+" should render");
  }
  assert.match(element("main").innerHTML,/Timer, music and reminders/);
});
