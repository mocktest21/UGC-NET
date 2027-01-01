import type {SupabaseClient} from "@supabase/supabase-js";

// UI read optimization only. Server-side RLS and sensitive mutations still authorize
// each request. Never persist student payloads to browser storage or share across users.
type AuthResult=Awaited<ReturnType<SupabaseClient["auth"]["getUser"]>>;
type Entry={value:unknown;expires:number};
type State={generation:number;userId:string|null;auth?:{value:AuthResult;expires:number};flight?:Promise<AuthResult>;reads:Map<string,Entry>;pending:Map<string,Promise<unknown>>};
const states=new WeakMap<SupabaseClient,State>();
const AUTH_TTL=5000,MAX_ENTRIES=12;
const INVALIDATE_KEY="mb-student-navigation-invalidated";
function clear(s:State){s.generation++;s.auth=undefined;s.flight=undefined;s.reads.clear();s.pending.clear()}
function state(db:SupabaseClient){
 let s=states.get(db);if(s)return s;
 s={generation:0,userId:null,reads:new Map(),pending:new Map()};states.set(db,s);
 const current=s;
 if(typeof window!=="undefined"){
  db.auth.onAuthStateChange((event,session)=>{
   const id=session?.user?.id??null;
   if(event==="SIGNED_OUT"||event==="USER_UPDATED"||event==="PASSWORD_RECOVERY"||(current.userId!==null&&current.userId!==id))clear(current);
   current.userId=id;
  });
  window.addEventListener("pagehide",()=>clear(current));
  window.addEventListener("offline",()=>clear(current));
  window.addEventListener("storage",event=>{if(event.key===INVALIDATE_KEY)clear(current)});
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")clear(current)});
 }
 return s;
}
export function invalidateStudentNavigation(db:SupabaseClient,broadcast=false){clear(state(db));if(broadcast&&typeof window!=="undefined")try{localStorage.setItem(INVALIDATE_KEY,String(Date.now()))}catch{}}
export async function verifiedStudentForRead(db:SupabaseClient):Promise<AuthResult>{
 if(typeof window==="undefined")return db.auth.getUser();
 const s=state(db);
 if(s.auth&&s.auth.expires>Date.now()&&navigator.onLine)return s.auth.value;
 if(s.flight)return s.flight;
 const version=s.generation;
 const task=(async()=>{
  const result=await db.auth.getUser();
  if(version!==s.generation)throw Error("Session changed. Please retry.");
  if(result.error||!result.data.user){clear(s);s.userId=null;return result}
  if(s.userId&&s.userId!==result.data.user.id){s.reads.clear();s.pending.clear()}
  s.userId=result.data.user.id;
  s.auth={value:result,expires:Date.now()+AUTH_TTL};
  return result;
 })();
 s.flight=task;
 try{return await task}finally{if(s.flight===task)s.flight=undefined}
}
export function getNavigationRead<T>(db:SupabaseClient,userId:string,key:string):T|undefined{
 const s=state(db);if(!navigator.onLine||s.userId!==userId||s.auth?.value.data.user?.id!==userId)return;
 const entry=s.reads.get(userId+":"+key);if(!entry)return;
 if(entry.expires<=Date.now()){s.reads.delete(userId+":"+key);return}
 return entry.value as T;
}
export async function navigationRead<T>(db:SupabaseClient,userId:string,key:string,fetcher:()=>Promise<T>,ttl=15000,force=false):Promise<T>{
 if(typeof window==="undefined")return fetcher();
 const s=state(db);
 if(!navigator.onLine||s.userId!==userId||s.auth?.value.data.user?.id!==userId)throw Error("Student session changed or offline. Please retry.");
 if(!force){const cached=getNavigationRead<T>(db,userId,key);if(cached!==undefined)return cached}
 const k=userId+":"+key;
 const pending=s.pending.get(k);if(pending)return pending as Promise<T>;
 const generation=s.generation;
 const task=(async()=>{
  const value=await fetcher();
  if(s.generation!==generation||s.userId!==userId)throw Error("Student session changed.");
  s.reads.delete(k);s.reads.set(k,{value,expires:Date.now()+ttl});
  while(s.reads.size>MAX_ENTRIES){const oldest=s.reads.keys().next();if(oldest.done)break;s.reads.delete(oldest.value)}
  return value;
 })();
 s.pending.set(k,task);
 try{return await task}finally{if(s.pending.get(k)===task)s.pending.delete(k)}
}
