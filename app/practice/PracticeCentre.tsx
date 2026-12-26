"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {useEffect,useRef,useState} from "react";
import {ArrowLeft,ArrowRight,BookOpen,CalendarDays,ChevronRight,ClipboardList,GraduationCap,SlidersHorizontal} from "lucide-react";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import PracticeShell from "./PracticeShell";
import s from "./practice-centre.module.css";

type Paper={id:string;code:string;name:string};
type Subject={id:string;paper_id:string;name:string};
type Context={examId:string;studentId:string;papers:Paper[];subjects:Subject[];preferred:Subject|null};
type Mock={id:string;title:string;description:string|null;duration_seconds:number;total_marks:number;previous?:{score:number|null;max_score:number|null}};
type Group={id:string;name:string;count:number};
const features=[
 {tone:"build",title:"Build Your Test",description:"Your topics. Your pace.",detail:"Paper · Units · Source · Time",action:"Create test",href:"/practice/build-test",Icon:SlidersHorizontal},
 {tone:"mocks",title:"Mock Tests",description:"Prepare for the real exam.",detail:"Full-length · Paper 1 · Paper 2",action:"Explore mocks",href:"#full-length-mocks",Icon:ClipboardList},
 {tone:"pyq",title:"PYQs",description:"Practise previous year questions.",detail:"Paper-wise · Unit-wise · Year-wise",action:"Practise PYQs",href:"#pyqs",Icon:BookOpen}
];
function Art({tone}:{tone:string}){
 if(tone==="build")return <svg viewBox="0 0 150 105" aria-hidden="true"><rect x="26" y="17" width="92" height="76" rx="13" fill="#3046B8" opacity=".08" transform="rotate(-9 72 55)"/><rect x="33" y="8" width="90" height="80" rx="12" fill="white" stroke="#D3DCF9" transform="rotate(5 78 48)"/><g stroke="#3046B8" strokeWidth="2.5" strokeLinecap="round"><path d="M48 30H108M48 49H108M48 68H108"/></g><g fill="#3046B8" stroke="white" strokeWidth="3"><circle cx="68" cy="30" r="7"/><circle cx="94" cy="49" r="7"/><circle cx="61" cy="68" r="7"/></g></svg>;
 if(tone==="mocks")return <svg viewBox="0 0 150 105" aria-hidden="true"><rect x="29" y="14" width="86" height="78" rx="10" fill="#B45309" opacity=".1" transform="rotate(-8 72 53)"/><rect x="43" y="12" width="68" height="78" rx="9" fill="white" stroke="#EAD5AE" transform="rotate(5 77 51)"/><rect x="61" y="8" width="32" height="13" rx="4" fill="#C38B34"/><g stroke="#B45309" strokeWidth="2" strokeLinecap="round" fill="none"><path d="M55 34l4 4 7-8M73 35h24M55 52l4 4 7-8M73 53h24M55 70l4 4 7-8M73 71h24"/></g></svg>;
 return <svg viewBox="0 0 150 105" aria-hidden="true"><rect x="27" y="18" width="96" height="72" rx="12" fill="#0F766E" opacity=".08"/><rect x="36" y="10" width="80" height="72" rx="10" fill="white" stroke="#B9DDD0"/><path d="M36 31H116V20Q116 10 106 10H46Q36 10 36 20Z" fill="#0F766E"/><path d="M55 5v13M97 5v13" stroke="#D2EBE3" strokeWidth="5" strokeLinecap="round"/><g fill="#D5EDE6"><rect x="48" y="42" width="12" height="10" rx="2"/><rect x="69" y="42" width="12" height="10" rx="2"/><rect x="90" y="42" width="12" height="10" rx="2"/><rect x="48" y="60" width="12" height="10" rx="2"/><rect x="90" y="60" width="12" height="10" rx="2"/></g><rect x="69" y="60" width="12" height="10" rx="2" fill="#0F766E"/></svg>;
}
function MockList({ctx}:{ctx:Context}){
 const router=useRouter(),lock=useRef(false);
 const [type,setType]=useState("full"),[filter,setFilter]=useState("all"),[tests,setTests]=useState<Mock[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[historyError,setHistoryError]=useState(false),[busy,setBusy]=useState("");
 useEffect(()=>{let active=true;setLoading(true);setError("");setHistoryError(false);setTests([]);void(async()=>{
  if(!ctx.preferred)return;
  const db=createSupabaseBrowserClient();
  const {data,error}=await db.from("tests").select("id,title,description,duration_seconds,total_marks").eq("exam_id",ctx.examId).eq("subject_id",ctx.preferred.id).eq("test_category","full_length").eq("status","published").order("published_at",{ascending:false});
  if(error)throw error;
  const rows=(data||[]) as Mock[];
  if(!active)return;
  setTests(rows);
  if(rows.length){const {data:attempts,error:attemptError}=await db.from("test_attempts").select("test_id,score,max_score,submitted_at").eq("student_id",ctx.studentId).in("test_id",rows.map(t=>t.id)).in("status",["submitted","auto_submitted"]).order("submitted_at",{ascending:false});
   if(!active)return;if(attemptError){setHistoryError(true);return}
   const latest=new Map<string,{score:number|null;max_score:number|null}>();for(const a of attempts||[])if(!latest.has(a.test_id))latest.set(a.test_id,{score:a.score,max_score:a.max_score});
   setTests(rows.map(t=>({...t,previous:latest.get(t.id)})));
  }
 })().catch(()=>{if(active)setError("Mocks could not be loaded. Please refresh and try again.")}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[ctx]);
 async function start(test:Mock){if(lock.current)return;lock.current=true;setBusy(test.id);setError("");try{const {data,error}=await createSupabaseBrowserClient().rpc("student_start_full_length_test",{p_test_id:test.id});if(error||!data?.test_id||!data?.attempt_id)throw new Error("Unable to start test");router.push("/practice/session?"+new URLSearchParams({test:data.test_id,attempt:data.attempt_id,minutes:String(Math.ceil(Number(data.duration_seconds)/60))}));}catch{setError("Could not start this mock. Please try again.");lock.current=false;setBusy("");}}
 const filtered=tests.filter(t=>filter==="all"||(filter==="attempted"?Boolean(t.previous):!t.previous));
 return <>
  <div className={s.tabs} role="group" aria-label="Mock type">{[{id:"full",name:"Full-length"},{id:"p1",name:"Paper 1"},{id:"p2",name:"Paper 2"}].map(t=><button key={t.id} type="button" disabled={!!busy} aria-pressed={type===t.id} onClick={()=>{setType(t.id);setFilter("all")}}>{t.name}</button>)}</div>
  <section className={s.mockHero}><h2>{type==="full"?"Full-Length Mock Tests":type==="p1"?"Paper 1 Mock Tests":(ctx.preferred?.name||"Paper 2")+" Mock Tests"}</h2><div className={s.metrics}>{[{v:type==="full"?150:type==="p1"?50:100,l:"Questions"},{v:type==="full"?180:type==="p1"?60:120,l:"Minutes"},{v:type==="full"?300:type==="p1"?100:200,l:"Marks"}].map(m=><div key={m.l}><strong>{m.v}</strong><small>{m.l}</small></div>)}</div>{type!=="full"&&<small>Suggested practice format</small>}</section>
  {error&&<div className={s.error} role="alert">{error}</div>}
  {type!=="full"?<div className={s.empty}>Fixed paper-wise mocks are not available yet. You can practise this paper using <Link href={"/practice/build-test?paper="+(type==="p1"?"PAPER_1":"PAPER_2")} className={s.secondary}>Build Your Test <ArrowRight size={16}/></Link>.</div>:!ctx.preferred?<div className={s.empty}>Choose your Paper 2 subject in <Link href="/profile">your profile</Link> to see relevant mocks.</div>:loading?<div className={s.empty} role="status">Loading published mocks…</div>:<>
  <div className={s.filter}><label htmlFor="mock-status">Published mocks</label><select id="mock-status" disabled={historyError||!!busy} value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All mocks</option><option value="attempted">Attempted</option><option value="unattempted">Not attempted</option></select></div>
  {historyError&&<p className={s.note}>Attempt history is temporarily unavailable.</p>}
  <div className={s.list}>{filtered.length?filtered.map(t=><article key={t.id} className={s.row}><span className={s.rowIcon}><ClipboardList size={22}/></span><div className={s.rowCopy}><h3>{t.title}</h3><p>150 Qs · {Math.ceil(t.duration_seconds/60)} min · {t.total_marks} marks</p>{t.previous?<p className={s.score}>Previous score: {t.previous.score??"—"}/{t.previous.max_score??"—"}</p>:<p>{historyError?"Attempt status unavailable":"Not attempted"}</p>}</div><button type="button" className={t.previous?s.secondary:s.primary} disabled={!!busy} onClick={()=>void start(t)}>{busy===t.id?"Preparing…":t.previous?"Reattempt":"Start test"}</button></article>):!error&&<div className={s.empty}>{tests.length?"No mocks match this filter.":"No full-length mocks published for your subject yet."}</div>}</div>
  </>}
 </>;
}
function PyqList({ctx}:{ctx:Context}){
 const [paper,setPaper]=useState(ctx.preferred?"PAPER_2":"PAPER_1"),[mode,setMode]=useState("year"),[years,setYears]=useState<Group[]>([]),[units,setUnits]=useState<Group[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const chosen=ctx.papers.find(p=>p.code===paper);
 const subject=paper==="PAPER_2"?ctx.preferred:ctx.subjects.find(s=>s.paper_id===chosen?.id);
 useEffect(()=>{let active=true;setLoading(true);setError("");setYears([]);setUnits([]);void(async()=>{
  if(!chosen||!subject||subject.paper_id!==chosen.id)return;
  const db=createSupabaseBrowserClient(),yr=new Map<string,number>(),unit=new Map<string,number>();
  const {data:unitRows,error:unitError}=await db.from("units").select("id,name").eq("subject_id",subject.id).eq("is_active",true).order("display_order");
  if(unitError)throw unitError;
  // Read only question metadata. Pagination avoids PostgREST's default 1000-row cap.
  for(let offset=0;;offset+=1000){const {data,error}=await db.from("questions").select("id,source_year,unit_id").eq("exam_id",ctx.examId).eq("paper_id",chosen.id).eq("subject_id",subject.id).eq("source_type","previous_year").eq("status","approved").order("id").range(offset,offset+999);if(error)throw error;if(!active)return;for(const q of data||[]){if(Number.isInteger(q.source_year)&&q.source_year>0){const key=String(q.source_year);yr.set(key,(yr.get(key)||0)+1)}if(q.unit_id)unit.set(q.unit_id,(unit.get(q.unit_id)||0)+1)}if((data||[]).length<1000)break;}
  if(active){setYears([...yr].sort((a,b)=>Number(b[0])-Number(a[0])).map(([id,count])=>({id,name:id,count})));setUnits((unitRows||[]).filter(u=>unit.has(u.id)).map(u=>({id:u.id,name:u.name,count:unit.get(u.id)||0})));}
 })().catch(()=>{if(active)setError("PYQ catalogue could not be loaded. Please refresh.")}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[ctx,chosen?.id,subject?.id]);
 const link=(unitId?:string)=>"/practice/build-test?"+new URLSearchParams({paper,source:"pyq",...(unitId?{unit:unitId}:{})}).toString();
 return <>
  <div className={s.subjectBanner}><span>UGC NET{subject?" · "+subject.name:""}</span><BookOpen size={21}/></div>
  <div className={s.tabs} role="group" aria-label="Paper">{["PAPER_1","PAPER_2"].map((p,i)=><button type="button" key={p} aria-pressed={paper===p} onClick={()=>setPaper(p)}>Paper {i+1}</button>)}</div>
  <div className={s.tabs} role="group" aria-label="PYQ grouping"><button type="button" aria-pressed={mode==="year"} onClick={()=>setMode("year")}>Year-wise</button><button type="button" aria-pressed={mode==="unit"} onClick={()=>setMode("unit")}>Unit-wise</button></div>
  {error&&<div className={s.error} role="alert">{error}</div>}
  {!subject?<div className={s.empty}>Choose your subject in <Link href="/profile">your profile</Link>.</div>:loading?<div className={s.empty} role="status">Loading PYQs…</div>:!error&&<>
   {mode==="year"&&years.length>0&&<p className={s.note}>Available year groups from the approved question bank. Year-specific test generation is not enabled yet.</p>}
   <div className={s.list}>{(mode==="year"?years:units).map(g=><article className={s.row} key={g.id}><span className={s.rowIcon} data-tone="pyq">{mode==="year"?<CalendarDays size={22}/>:<BookOpen size={22}/>}</span><div className={s.rowCopy}><h3>{g.name}</h3><p>{g.count.toLocaleString("en-IN")} approved questions</p></div>{mode==="unit"&&<Link className={s.secondary} href={link(g.id)}>Practise <ChevronRight size={16}/></Link>}</article>)}
   {(mode==="year"?years:units).length===0&&<div className={s.empty}>{mode==="year"?"No approved PYQs have year metadata for this paper.":"No approved unit-wise PYQs available for this paper."}</div>}
   </div><div className={s.filter} style={{marginTop:14}}><span className={s.note}>Choose question count and time.</span><Link className={s.primary} href={link()}>Practise all PYQs <ArrowRight size={16}/></Link></div>
  </>}
 </>;
}
export default function PracticeCentre(){
 const router=useRouter();
 const [ctx,setCtx]=useState<Context|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[view,setView]=useState<"home"|"mocks"|"pyq">("home");
 useEffect(()=>{const change=()=>{const hash=window.location.hash;setView(hash==="#full-length-mocks"?"mocks":hash==="#pyqs"?"pyq":"home")};change();window.addEventListener("hashchange",change);return()=>window.removeEventListener("hashchange",change)},[]);
 useEffect(()=>{let active=true;void(async()=>{const db=createSupabaseBrowserClient();const {data:{user},error:authError}=await db.auth.getUser();if(authError||!user){router.replace("/login");return}if(user.user_metadata?.onboarding_completed!==true){router.replace("/onboarding");return}const {data:exam,error:examError}=await db.from("exams").select("id").eq("code","UGC_NET").eq("is_active",true).maybeSingle();if(examError||!exam)throw new Error("Exam unavailable");const [papers,subjects,pref]=await Promise.all([db.from("papers").select("id,code,name").eq("exam_id",exam.id).eq("is_active",true).order("display_order"),db.from("subjects").select("id,paper_id,name").eq("exam_id",exam.id).eq("is_active",true).order("display_order"),db.from("student_exam_preferences").select("selected_subject_id").eq("student_id",user.id).eq("exam_id",exam.id).maybeSingle()]);if(papers.error||subjects.error||pref.error)throw new Error("Exam configuration unavailable");const subjectRows=(subjects.data||[]) as Subject[],paperRows=(papers.data||[]) as Paper[];const p2=paperRows.find(p=>p.code==="PAPER_2");const preferred=subjectRows.find(x=>x.id===pref.data?.selected_subject_id&&x.paper_id===p2?.id)||null;if(active)setCtx({examId:exam.id,studentId:user.id,papers:paperRows,subjects:subjectRows,preferred});})().catch(()=>{if(active)setError("Practice Centre could not load your exam information. Refresh to try again.")}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[router]);
 function back(){window.history.pushState(null,"",window.location.pathname);setView("home");window.scrollTo(0,0)}
 return <PracticeShell><main className={s.main}>
  {view!=="home"&&<button type="button" className={s.back} style={{border:0,background:"transparent",cursor:"pointer",padding:0}} onClick={back}><ArrowLeft size={17}/>Practice Centre</button>}
  <div className={s.heading}><h1>{view==="home"?"Practice Centre":view==="mocks"?"Mock Tests":"Previous Year Questions"}</h1><span className={s.exam}><GraduationCap size={18}/>UGC NET{ctx?.preferred?" · "+ctx.preferred.name:""}</span></div>
  {error&&<div className={s.error} role="alert">{error} <button type="button" className={s.secondary} onClick={()=>window.location.reload()}>Retry</button></div>}
  {loading?<div className={s.empty} role="status">Preparing your practice centre…</div>:ctx&&(view==="home"?<div className={s.cards}>{features.map(({tone,title,description,detail,action,href,Icon},i)=>{const content=<><div className={s.top}><span className={s.featureIcon}><Icon size={25} aria-hidden="true"/></span><span className={s.number}>0{i+1}</span></div><div className={s.art}><Art tone={tone}/></div><div className={s.copy}><h2>{title}</h2><p>{description}</p></div><span className={s.features}>{detail}</span><span className={s.action}>{action}<ArrowRight size={17} aria-hidden="true"/></span></>;return tone==="build"?<Link key={tone} className={s.feature} data-tone={tone} href={href}>{content}</Link>:<a key={tone} className={s.feature} data-tone={tone} href={href} onClick={()=>{setView(tone==="mocks"?"mocks":"pyq");window.scrollTo(0,0)}}>{content}</a>})}</div>:view==="mocks"?<MockList ctx={ctx}/>:<PyqList ctx={ctx}/>)}
  <footer className={s.footer}>Mock Buddy</footer>
 </main></PracticeShell>;
}
