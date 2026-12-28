"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {useEffect,useRef,useState} from "react";
import {ArrowLeft,ArrowRight,BookOpen,CalendarDays,ChevronRight,ClipboardList,GraduationCap,History,SlidersHorizontal} from "lucide-react";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import PracticeShell from "./PracticeShell";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import s from "./practice-centre.module.css";

type Paper={id:string;code:string;name:string};
type Subject={id:string;paper_id:string;name:string};
type Context={examId:string;studentId:string;papers:Paper[];subjects:Subject[];preferred:Subject|null};
type Mock={id:string;title:string;description:string|null;duration_seconds:number;total_marks:number;previous?:{score:number|null;max_score:number|null}};
type Group={id:string;name:string;count:number};
const features=[
 {tone:"build",title:"Build Your Test",description:"Practise what you need.",detail:"Paper · Units · Source · Time",action:"Create test",href:"/practice/build-test",Icon:SlidersHorizontal},
 {tone:"mocks",title:"Mock Tests",description:"Experience exam-style tests.",detail:"Full-length · Paper 1 · Paper 2",action:"Explore mocks",href:"#full-length-mocks",Icon:ClipboardList},
 {tone:"pyq",title:"PYQs",description:"Learn from past examinations.",detail:"Paper-wise · Unit-wise · Year-wise",action:"Practise PYQs",href:"#pyqs",Icon:BookOpen}
];
function PreparationBanner(){
 return <section className={s.preparationBanner} aria-labelledby="preparation-heading">
  <div className={s.bannerCopy}><small>YOUR PREPARATION SPACE</small><h2 id="preparation-heading"><span className={s.bannerDesktop}>Prepare with purpose.</span><span className={s.bannerMobile}>Every question counts.</span></h2><p>Build confidence. Test your knowledge. Improve with every attempt.</p></div>
  <svg className={s.bannerArt} viewBox="0 0 300 128" preserveAspectRatio="xMaxYMid slice" aria-hidden="true"><g fill="none" stroke="#b9c8ff" strokeWidth="1" opacity=".15">{Array.from({length:13},(_,i)=><ellipse key={i} cx="270" cy="110" rx={30+i*12} ry={25+i*8} transform="rotate(-38 270 110)"/>)}</g><g transform="translate(165 15)" fill="none" stroke="#e4ebff" strokeWidth="2.2"><circle cx="55" cy="49" r="40" opacity=".4"/><circle cx="55" cy="49" r="28" opacity=".6"/><circle cx="55" cy="49" r="15" opacity=".8"/><circle cx="55" cy="49" r="4" fill="#e4ebff"/><path d="M55 49L99 5M82 5H99V22" strokeLinecap="round" strokeLinejoin="round"/></g></svg>
 </section>;
}
type PracticeHistoryItem={id:string;title:string;type:string;mock:boolean;date:string;score:number|null;maxScore:number|null};
function PracticeHistory({ctx}:{ctx:Context}){
 const [expanded,setExpanded]=useState(false),[page,setPage]=useState(0),[rows,setRows]=useState<PracticeHistoryItem[]>([]),[more,setMore]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 useEffect(()=>{let active=true;setLoading(true);setError(false);const size=expanded?10:2,offset=expanded?page*size:0;
  void(async()=>{const db=createSupabaseBrowserClient();
   const {data,error}=await db.from("test_attempts").select("id,submitted_at,score,max_score,tests!inner(title,mode,exam_id,test_category)").eq("student_id",ctx.studentId).eq("tests.mode","practice").eq("tests.exam_id",ctx.examId).in("status",["submitted","auto_submitted"]).not("submitted_at","is",null).order("submitted_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+size);
   if(error)throw error;
   if(!active)return;
   const items=data||[];setMore(items.length>size);
   setRows(items.slice(0,size).map((a:any)=>{const test=Array.isArray(a.tests)?a.tests[0]:a.tests;const mock=test?.test_category==="full_length";return {id:a.id,title:test?.title||"Completed practice",type:mock?"Full-length mock":"Practice test",mock,date:a.submitted_at,score:a.score,maxScore:a.max_score};}));
  })().catch(()=>{if(active){setError(true);setRows([]);setMore(false);}}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[ctx.studentId,ctx.examId,expanded,page,retry]);
 const toggle=()=>{setLoading(true);setPage(0);setExpanded(v=>!v)};
 const formatDate=(date:string)=>{const value=new Date(date);return Number.isFinite(value.getTime())?new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Kolkata"}).format(value):"—"};
 return <section className={s.history} aria-labelledby="practice-history-heading">
  <div className={s.sectionHeading}><h2 id="practice-history-heading"><span className={s.bannerDesktop}>{expanded?"Practice history":"Recent practice"}</span><span className={s.bannerMobile}>Practice history</span></h2>{(expanded||more)&&<button type="button" className={s.historyLink} onClick={toggle} disabled={loading} aria-expanded={expanded}>{expanded?"Show recent":"View all results"}<ChevronRight size={15} aria-hidden="true"/></button>}</div>
  <div className={s.historyPanel} aria-busy={loading}>
   {loading?<div className={s.historyEmpty} role="status"><span className={s.historyEmptyIcon}><History size={24} aria-hidden="true"/></span><div className={s.historyEmptyCopy}><p>Loading practice history…</p></div></div>:error?<div className={s.historyEmpty} role="alert"><div className={s.historyEmptyCopy}><p>Practice history is temporarily unavailable.</p></div><button type="button" className={s.historyLink} onClick={()=>setRetry(n=>n+1)}>Retry</button></div>:rows.length===0?<div className={s.historyEmpty}><span className={s.historyEmptyIcon}><History size={24} aria-hidden="true"/></span><div className={s.historyEmptyCopy}><strong>{expanded&&page>0?"No more results.":"Your preparation journey starts here."}</strong><p>{expanded&&page>0?"Go back to the previous page.":"Your completed tests and scores will appear here."}</p></div>{!expanded&&<Link className={s.primary} href="/practice/build-test">Create first test <ArrowRight size={16}/></Link>}</div>:<>
    <div className={s.historyHeader} aria-hidden="true"><span>TEST</span><span>TYPE</span><span>DATE</span><span>SCORE</span><span/></div>
    {rows.map(row=><Link key={row.id} href={"/practice/result?"+new URLSearchParams({attempt:row.id}).toString()} className={s.historyRow} aria-label={"View result for "+row.title+(row.score!==null&&row.maxScore!==null?", score "+row.score+" out of "+row.maxScore:"")}>
     <span className={s.historyName}><span className={s.historyIcon} data-mock={row.mock}><ClipboardList size={18} aria-hidden="true"/></span><span className={s.historyText}><strong>{row.title}</strong><small className={s.historyMobileType}>{row.type} · {formatDate(row.date)}</small></span></span>
     <span className={s.historyType}>{row.type}</span><span className={s.historyDate}>{formatDate(row.date)}</span><strong className={s.historyScore}>{row.score!==null&&row.maxScore!==null?row.score+"/"+row.maxScore:"—"}</strong><span className={s.historyResult}><span>View result</span><ChevronRight size={16} aria-hidden="true"/></span>
    </Link>)}
   </>}
   {expanded&&!loading&&!error&&(page>0||more)&&<div className={s.historyPager}><button type="button" disabled={page===0} onClick={()=>{setLoading(true);setPage(p=>Math.max(0,p-1))}}>Previous</button><span>Page {page+1}</span><button type="button" disabled={!more} onClick={()=>{setLoading(true);setPage(p=>p+1)}}>Next</button></div>}
  </div>
 </section>;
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
  {loading?<MockMasterLoading variant="builder" title="Preparing your practice centre…"/>:ctx&&(view==="home"?<>
   <PreparationBanner/>
   <div className={`${s.sectionHeading} ${s.chooseHeading}`}><h2>Choose your practice</h2></div>
   <div className={s.cards}>{features.map(({tone,title,description,detail,action,href,Icon})=>{const content=<><span className={s.featureIcon}><Icon size={25} aria-hidden="true"/></span><div className={s.copy}><h2>{title}</h2><p>{description}</p><span className={s.mobileDetail}>{tone==="pyq"?"Year-wise · Unit-wise":detail}</span></div><span className={s.features}>{detail}</span><span className={s.action}>{action}<ArrowRight size={17} aria-hidden="true"/></span><ChevronRight className={s.mobileChevron} size={18} aria-hidden="true"/></>;return tone==="build"?<Link key={tone} className={s.feature} data-tone={tone} href={href}>{content}</Link>:<a key={tone} className={s.feature} data-tone={tone} href={href} onClick={()=>{setView(tone==="mocks"?"mocks":"pyq");window.scrollTo(0,0)}}>{content}</a>})}</div>
   <PracticeHistory ctx={ctx}/>
  </>:view==="mocks"?<MockList ctx={ctx}/>:<PyqList ctx={ctx}/>)}
  <footer className={s.footer}>Mock Buddy · Practice. Improve. Achieve.</footer>
 </main></PracticeShell>;
}
