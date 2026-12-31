"use client";
import {recordFeature} from "@/lib/student/feature-usage";
import {useEffect,useMemo,useState} from "react";
import {useRouter} from "next/navigation";
import Link from "next/link";
import {Search,X,CalendarDays,Clock3,FileQuestion,Target,Trophy,Radio,CheckCircle2,Bell,ArrowRight} from "lucide-react";
import StudentWorkspaceHeader from "@/components/navigation/StudentWorkspaceHeader";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";

type Test={id:string;title:string;description:string|null;paper:string|null;subject:string|null;starts_at:string;ends_at:string;duration_seconds:number;total_marks:number;question_count:number;participant_count:number;attempt_status:string|null;active_attempt_id?:string|null;result_attempt_id:string|null;my_score:number|null;my_rank:number|null};
type Kind="live"|"upcoming"|"completed"|"missed";
type Filter="all"|"live"|"upcoming"|"past";
const date=(v:string)=>new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",timeZone:"Asia/Kolkata"}).format(new Date(v));
const time=(v:string)=>new Intl.DateTimeFormat("en-IN",{hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"}).format(new Date(v));
const countdown=(ms:number)=>{const s=Math.max(0,Math.floor(ms/1000)),days=Math.floor(s/86400);return (days?days+"d ":"")+[Math.floor(s%86400/3600),Math.floor(s%3600/60),s%60].map(x=>String(x).padStart(2,"0")).join(":");};
const submitted=(t:Test)=>t.attempt_status==="submitted"||t.attempt_status==="auto_submitted";
const kind=(t:Test,now:number):Kind=>Date.parse(t.starts_at)>now?"upcoming":submitted(t)?"completed":Date.parse(t.ends_at)>now?"live":"missed";
const schedule=(t:Test)=>date(t.starts_at)+" · "+time(t.starts_at)+" – "+(date(t.starts_at)===date(t.ends_at)?"":date(t.ends_at)+" ")+time(t.ends_at);
function calendar(t:Test){
 const esc=(s:string)=>s.replace(/\\/g,"\\\\").replace(/\r?\n/g,"\\n").replace(/,/g,"\\,").replace(/;/g,"\\;");
 const stamp=(v:string)=>new Date(v).toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,"");
 const data=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Mock Buddy//Live Tests//EN","BEGIN:VEVENT","UID:"+t.id+"@mockbuddy","DTSTAMP:"+stamp(new Date().toISOString()),"DTSTART:"+stamp(t.starts_at),"DTEND:"+stamp(t.ends_at),"SUMMARY:"+esc(t.title),"DESCRIPTION:Live test window · Mock Buddy","BEGIN:VALARM","TRIGGER:-PT15M","ACTION:DISPLAY","DESCRIPTION:Mock Buddy live test starts in 15 minutes","END:VALARM","END:VEVENT","END:VCALENDAR"].join("\r\n");
 const url=URL.createObjectURL(new Blob([data],{type:"text/calendar;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="mock-buddy-live-test.ics";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function LiveTestsClient(){
 const router=useRouter();const [db]=useState(()=>createSupabaseBrowserClient());
 const [name,setName]=useState("Student"),[tests,setTests]=useState<Test[]>([]),[now,setNow]=useState(Date.now),[query,setQuery]=useState(""),[filter,setFilter]=useState<Filter>("all"),[limit,setLimit]=useState(24),[loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState(""),[retry,setRetry]=useState(0);
 useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(timer);},[]);
 useEffect(()=>{let active=true;const load=async()=>{const {data,error}=await db.rpc("student_get_live_catalog");if(active){if(error)setError(error.message);else{setTests((data||[]) as Test[]);setError("");void recordFeature("live_test");}setLoading(false);}};void(async()=>{const {data,error}=await db.auth.getUser();if(!active)return;if(error){setError(error.message);setLoading(false);return;}if(!data.user){router.replace("/login");return;}setName(String(data.user.user_metadata?.full_name||"Student").split(/\s+/)[0]);await load();})().catch(()=>{if(active){setError("Unable to load live tests.");setLoading(false);}});const interval=window.setInterval(()=>{void load().catch(()=>{});},30000);return()=>{active=false;window.clearInterval(interval);};},[db,router,retry]);
 const ordered=useMemo(()=>tests.map(t=>({...t,kind:kind(t,now)})).sort((a,b)=>{const order={live:0,upcoming:1,completed:2,missed:2};return order[a.kind]-order[b.kind]||(a.kind==="live"?Date.parse(a.ends_at)-Date.parse(b.ends_at):a.kind==="upcoming"?Date.parse(a.starts_at)-Date.parse(b.starts_at):Date.parse(b.ends_at)-Date.parse(a.ends_at));}),[tests,now]);
 const matches=ordered.filter(t=>(filter==="all"||t.kind===filter||filter==="past"&&(t.kind==="completed"||t.kind==="missed"))&&[t.title,t.subject,t.paper,t.description].filter(Boolean).join(" ").toLowerCase().includes(query.trim().toLowerCase()));
 const counts={all:ordered.length,live:ordered.filter(t=>t.kind==="live").length,upcoming:ordered.filter(t=>t.kind==="upcoming").length,past:ordered.filter(t=>t.kind==="completed"||t.kind==="missed").length};
 async function start(t:Test,practice=false){if(busy)return;setBusy(t.id);setError("");try{if(!practice&&t.attempt_status==="in_progress"&&t.active_attempt_id){router.push("/practice/session?"+new URLSearchParams({test:t.id,attempt:t.active_attempt_id,minutes:String(Math.ceil(t.duration_seconds/60))}));return;}const {data,error}=practice?await db.rpc("student_start_completed_live_test",{p_source_live_test_id:t.id}):await db.rpc("student_start_live_test",{p_test_id:t.id});if(error||!data)throw new Error(error?.message||"Unable to start test.");router.push("/practice/session?"+new URLSearchParams({test:data.test_id,attempt:data.attempt_id,minutes:String(Math.ceil(data.duration_seconds/60))}));}catch(e){setError(e instanceof Error?e.message:"Unable to start test.");}finally{setBusy("");}}
 if(loading)return <MockMasterLoading variant="workspace" title="Loading scheduled tests"/>;
 return <main className="mm-workspace-page"><StudentWorkspaceHeader name={name}/><section className="mm-workspace-content mb-live-catalog">
 <div className="mb-live-head"><h1>Live Tests</h1><div className="mb-live-search"><Search size={17}/><input aria-label="Search tests" placeholder="Search tests..." value={query} onChange={e=>{setQuery(e.target.value);setLimit(24);}}/>{query&&<button aria-label="Clear search" onClick={()=>setQuery("")}><X size={16}/></button>}</div></div>
 <div className="mb-live-filters" role="group" aria-label="Test categories">{([["all","All"],["live","Live"],["upcoming","Upcoming"],["past","Past"]] as const).map(([id,label])=><button key={id} aria-pressed={filter===id} onClick={()=>{setFilter(id);setLimit(24);}}>{label} ({counts[id]})</button>)}</div>
 {error&&<div className="mm-workspace-error" role="alert">{error} <button onClick={()=>setRetry(x=>x+1)}>Retry</button></div>}
 <div className="mb-live-grid">{matches.slice(0,limit).map(t=>{const StatusIcon=t.kind==="live"?Radio:t.kind==="upcoming"?CalendarDays:t.kind==="completed"?CheckCircle2:Clock3;const ended=Date.parse(t.ends_at)<=now;return <article key={t.id} className="mb-live-card" data-kind={t.kind}>
 <div className="mb-live-card-head"><div><h2>{t.title}</h2>{(t.paper||t.subject)&&<small>{[t.paper,t.subject].filter(Boolean).join(" · ")}</small>}</div><span><StatusIcon size={13}/>{t.kind==="live"?"Live now":t.kind==="upcoming"?"Upcoming":t.kind==="completed"?"Completed":"Missed"}</span></div>
 <div className="mb-live-date"><CalendarDays size={13}/>{schedule(t)}</div>
 <div className="mb-live-metrics"><span><FileQuestion size={13}/>{t.question_count} Qs</span><span><Clock3 size={13}/>{Math.ceil(t.duration_seconds/60)} min</span><span><Target size={13}/>{t.total_marks} marks</span></div>
 <div className="mb-live-foot">{t.kind==="live"?<><div><strong>{countdown(Date.parse(t.ends_at)-now)}</strong><small>Closes in · {t.participant_count} joined</small></div><button disabled={!!busy||!!t.attempt_status&&t.attempt_status!=="in_progress"} onClick={()=>void start(t)}>{busy===t.id?"Preparing…":t.attempt_status==="in_progress"?"Continue":t.attempt_status?"Attempt unavailable":"Start Test"}{(!t.attempt_status||t.attempt_status==="in_progress")&&<ArrowRight size={14}/>}</button></>:t.kind==="upcoming"?<><div><strong>{countdown(Date.parse(t.starts_at)-now)}</strong><small>Starts in · IST</small></div><button title="Download calendar reminder (.ics); open it in your calendar to enable the alert" onClick={()=>calendar(t)}><Bell size={14}/> Remind Me</button></>:t.kind==="completed"?<><div><strong>{t.my_score==null?"Result awaited":t.my_score+"/"+t.total_marks}</strong><small>{t.my_rank==null?"Rankings awaited":"Rank #"+t.my_rank}</small></div>{ended&&<Link className="mb-live-secondary" aria-label="Leaderboard" title="Leaderboard" href={"/live-test/leaderboard?test="+t.id}><Trophy size={16}/></Link>}{t.result_attempt_id&&<Link className="mb-live-primary" href={"/practice/result?attempt="+t.result_attempt_id}>Result <ArrowRight size={13}/></Link>}</>:<><div><strong>Window closed</strong><small>{t.attempt_status?"Attempt unfinished":"Not attempted"}</small></div><Link className="mb-live-secondary" aria-label="Leaderboard" title="Leaderboard" href={"/live-test/leaderboard?test="+t.id}><Trophy size={16}/></Link><button disabled={!!busy} onClick={()=>void start(t,true)}>{busy===t.id?"Preparing…":"Practise"}</button></>}</div>
 </article>;})}</div>
 {!matches.length&&!error&&<div className="mb-live-empty"><span className="mb-live-empty-icon">{query?<Search size={23}/>:<CalendarDays size={23}/>}</span><h2>{query?"No matching tests":filter==="live"?"No tests live right now":filter==="upcoming"?"No upcoming tests":filter==="past"?"No past tests yet":"No live tests scheduled"}</h2><p>{query?"Try another test name, paper or subject.":filter==="past"?"Completed and missed tests will appear here.":"Published tests for your exam will appear here when scheduled."}</p>{(query||filter!=="all")?<button onClick={()=>{setQuery("");setFilter("all");setLimit(24);}}>Clear filters</button>:<button onClick={()=>setRetry(x=>x+1)}>Refresh tests</button>}</div>}
 {!!matches.length&&<div className="mb-live-more"><small>Showing {Math.min(matches.length,limit)} of {matches.length} tests</small>{matches.length>limit&&<button onClick={()=>setLimit(x=>x+24)}>Load more</button>}</div>}
 </section><style jsx global>{`
 .mb-live-catalog{display:grid;gap:12px;color:#172033}.mb-live-head{display:flex;align-items:center;justify-content:space-between;gap:12px}.mb-live-head h1{font-size:24px;margin:0;font-weight:700}.mb-live-search{display:flex;align-items:center;gap:8px;width:min(420px,50%);border:1px solid #dce3ef;border-radius:9px;background:white;color:#64748b;padding:0 10px}.mb-live-search input{width:100%;min-width:0;border:0;outline:0;background:transparent;height:40px;font:inherit;color:#172033}.mb-live-search:focus-within{outline:2px solid #a5b4fc}.mb-live-search button{border:0;background:transparent;cursor:pointer;color:#64748b;padding:6px}.mb-live-filters{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:4px;border-radius:9px;background:#e8ebf3;position:sticky;top:0;z-index:4}.mb-live-filters button{background:transparent;border:0;border-radius:6px;min-height:38px;cursor:pointer;color:#526079;font-weight:600;font-size:13px;padding:6px 3px;white-space:nowrap}.mb-live-filters button[aria-pressed=true]{background:#4338ca;color:white}.mb-live-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;align-items:stretch}.mb-live-card{--ink:#64748b;--line:#94a3b8;--bg:#f6f7fb;--border:#dce3eb;display:flex;flex-direction:column;gap:8px;border:1px solid var(--border);border-top:3px solid var(--line);border-radius:11px;padding:11px;background:var(--bg);min-width:0}.mb-live-card[data-kind=live]{--ink:#15803d;--line:#16a34a;--bg:#f0fdf4;--border:#c8e8d2}.mb-live-card[data-kind=upcoming]{--ink:#4338ca;--line:#6366f1;--bg:#f5f3ff;--border:#ddd6fe}.mb-live-card[data-kind=completed]{--ink:#0369a1;--line:#0284c7;--bg:#f0f9ff;--border:#bae6fd}.mb-live-card-head{display:flex;align-items:flex-start;gap:7px}.mb-live-card-head>div{min-width:0;flex:1}.mb-live-card-head h2{font-size:15px;line-height:1.3;font-weight:650;margin:0;overflow-wrap:anywhere}.mb-live-card-head small,.mb-live-card small{font-size:11px;color:#64748b;line-height:1.4}.mb-live-card-head>span{display:flex;align-items:center;gap:4px;color:var(--ink);font-size:11px;font-weight:600;white-space:nowrap}.mb-live-date,.mb-live-metrics,.mb-live-metrics span{display:flex;align-items:center;gap:5px;font-size:11.5px;color:#526079}.mb-live-metrics{gap:12px;flex-wrap:wrap}.mb-live-foot{margin-top:auto;border-top:1px solid var(--border);padding-top:8px;display:flex;align-items:center;gap:6px}.mb-live-foot>div{min-width:0;flex:1;display:grid;gap:2px}.mb-live-foot strong{color:var(--ink);font-size:14px;font-variant-numeric:tabular-nums}.mb-live-foot button,.mb-live-primary,.mb-live-secondary{border:0;background:var(--ink);color:white;border-radius:7px;min-height:36px;display:inline-flex;align-items:center;justify-content:center;gap:5px;font-size:12px;font-weight:600;padding:7px 9px;text-decoration:none;cursor:pointer;white-space:nowrap}.mb-live-secondary{color:var(--ink);border:1px solid var(--border);background:white}.mb-live-foot button:disabled{opacity:.6;cursor:not-allowed}.mb-live-empty,.mb-live-more{display:grid;justify-items:center;gap:8px;text-align:center;padding:15px;color:#64748b}.mb-live-empty h2,.mb-live-empty p{margin:0}.mb-live-empty button,.mb-live-more button{border:1px solid #c7d2fe;background:white;color:#4338ca;border-radius:8px;padding:8px 14px;cursor:pointer}
 @media(max-width:1080px){.mb-live-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:700px){.mb-live-head{align-items:stretch;flex-direction:column;gap:8px}.mb-live-head h1{font-size:21px}.mb-live-search{width:100%}.mb-live-grid{grid-template-columns:1fr}.mb-live-card{padding:10px;gap:7px}.mb-live-foot button,.mb-live-primary,.mb-live-secondary{min-height:40px}.mb-live-filters button{font-size:12px}}
 
 /* Scope compact workspace sizing to Live Tests; inherited page min-height and
    grid auto track stretching must not enlarge filters, cards or empty states. */
 .mm-workspace-page .mm-workspace-content.mb-live-catalog{width:calc(100% - 2 * var(--mb-workspace-gutter,24px));max-width:none;min-width:0;margin:0 auto;padding:16px 0 32px;display:grid;grid-template-columns:minmax(0,1fr);align-content:start;align-items:start;grid-auto-rows:max-content;gap:12px}
 .mb-live-catalog :is(.mb-live-head,.mb-live-filters,.mb-live-grid,.mb-live-card,.mb-live-card-head,.mb-live-foot){min-width:0;max-width:100%}
 .mb-live-catalog .mb-live-grid{align-content:start;align-items:start;gap:12px}
 .mb-live-catalog .mb-live-card{min-height:150px;box-shadow:0 2px 7px #1720330b}
 .mb-live-catalog .mb-live-filters{position:static;align-self:start}
 .mb-live-catalog .mb-live-date{line-height:1.4;overflow-wrap:anywhere}
 .mb-live-catalog :is(.mb-live-date,.mb-live-metrics,.mb-live-card-head>span) svg{flex:none}
 .mb-live-catalog .mb-live-foot>div{overflow-wrap:anywhere}
 .mb-live-catalog .mb-live-foot small{line-height:1.35}
 .mb-live-catalog .mb-live-empty{background:#fff;border:1px dashed #dce3ef;border-radius:12px;min-height:0;padding:24px 16px;gap:7px;align-content:center}
 .mb-live-catalog .mb-live-empty h2{font-size:16px;color:#172033}
 .mb-live-catalog .mb-live-empty p{font-size:12px}
 .mb-live-empty-icon{display:grid;place-items:center;width:44px;height:44px;border-radius:10px;background:#eeedff;color:#4338ca}
 .mb-live-catalog .mb-live-more{padding:5px 0}
 @media(max-width:760px){
  .mm-workspace-page .mm-workspace-content.mb-live-catalog{width:100%!important;max-width:100%;min-height:0!important;margin:0!important;padding:10px var(--mb-workspace-gutter,12px) calc(24px + env(safe-area-inset-bottom,0px))!important;gap:9px}
  .mb-live-catalog .mb-live-head{align-items:stretch;flex-direction:column;gap:8px}
  .mb-live-catalog .mb-live-search{width:100%;max-width:100%;min-width:0}
  .mb-live-catalog .mb-live-search input{font-size:16px}
  .mb-live-catalog .mb-live-grid{grid-template-columns:minmax(0,1fr);gap:10px}
  .mb-live-catalog .mb-live-card{min-height:0;padding:11px;gap:7px}
  .mb-live-catalog .mb-live-filters button{min-height:42px;line-height:1.3}
  .mb-live-catalog .mb-live-foot :is(button,a){min-height:44px;flex:none}
  .mb-live-catalog .mb-live-foot{flex-wrap:wrap}
  .mb-live-catalog .mb-live-foot>div{flex:1 1 105px}
 }
 @media(max-width:360px){
  .mb-live-catalog .mb-live-card-head h2{font-size:14px}
  .mb-live-catalog .mb-live-card-head>span{font-size:10px}
  .mb-live-catalog .mb-live-metrics{gap:8px}
  .mb-live-catalog .mb-live-foot :is(button,a){font-size:11px;padding:7px}
 }
 `}</style></main>;
}
