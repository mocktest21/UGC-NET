"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {useEffect,useRef,useState} from "react";
import {ArrowLeft,ArrowRight,ArrowUpRight,BookOpen,CalendarDays,ChevronRight,ClipboardList,GraduationCap,History,SlidersHorizontal} from "lucide-react";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import PracticeShell from "./PracticeShell";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import s from "./practice-centre.module.css";

type Paper={id:string;code:string;name:string};
type Subject={id:string;paper_id:string;name:string};
type Context={examId:string;studentId:string;papers:Paper[];subjects:Subject[];preferred:Subject|null};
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
type PracticeHistoryItem={id:string;title:string;type:string;mock:boolean;date:string;score:number|null;maxScore:number|null;accuracy:number|null;correct:number|null;incorrect:number|null;skipped:number|null};
const finiteNumber=(value:unknown):number|null=>value===null||value===undefined||value===""||!Number.isFinite(Number(value))?null:Number(value);
const compactNumber=(value:number|null)=>value===null?"—":new Intl.NumberFormat("en-IN",{maximumFractionDigits:2}).format(value);
function TileArt({tone}:{tone:string}){
 return <svg className={s.mobileTileArt} viewBox="0 0 64 54" aria-hidden="true">
  {tone==="build"?<g transform="rotate(-7 30 25)"><rect x="10" y="10" width="48" height="36" rx="6" fill="#bec8f5"/><rect x="5" y="4" width="48" height="36" rx="6" fill="white" stroke="#c4cbf1"/>{[13,22,31].map((y,j)=><g key={y}><path d={`M12 ${y}h34`} stroke="#c9d0f3" strokeWidth="2.5" strokeLinecap="round"/><circle cx={19+j*9} cy={y} r="3.5" fill="#5055d7"/></g>)}</g>:tone==="mocks"?<g transform="rotate(7 31 26)"><rect x="15" y="8" width="36" height="44" rx="5" fill="#dfc394"/><rect x="10" y="3" width="36" height="44" rx="5" fill="white" stroke="#e9d1a5"/><rect x="19" y="1" width="18" height="6" rx="2" fill="#d99a36"/>{[15,25,35].map(y=><path key={y} d={`M16 ${y}l3 3 4-6M27 ${y}h14`} stroke="#b77925" strokeWidth="1.5" fill="none"/>)}<circle cx="50" cy="39" r="12" fill="#d99a36" stroke="#fff4e2" strokeWidth="2"/><path d="M50 32v7l5 3" stroke="white" strokeWidth="1.7" fill="none" strokeLinecap="round"/></g>:tone==="pyq"?<g transform="rotate(-5 32 28)"><rect x="2" y="37" width="59" height="11" rx="3" fill="#80bdac"/><rect x="8" y="24" width="51" height="13" rx="3" fill="#27897c"/><rect x="14" y="11" width="45" height="13" rx="3" fill="white" stroke="#aad9cb"/><path d="M19 17h34M14 30h38M8 42h47" stroke="#bcdcd2" strokeWidth="1.6"/><path d="M44 11h7v19l-3.5-3-3.5 3Z" fill="#d99a36"/></g>:<g transform="rotate(6 30 25)"><rect x="8" y="9" width="54" height="41" rx="6" fill="#d4c0f2"/><rect x="3" y="4" width="54" height="41" rx="6" fill="white" stroke="#d8c9f6"/>{[11,19,16,28,32].map((h,j)=><rect key={j} x={10+j*9} y={39-h} height={h} width="6" rx="2" fill={j===4?"#7c3aed":"#c4b5fd"}/>)}<path d="M13 26l9-9 9 4 9-9 9-4" stroke="#7c3aed" strokeWidth="1.5" fill="none"/></g>}
 </svg>;
}
function MobilePractice({onNavigate,onHistory}:{onNavigate:(view:"mocks"|"pyq")=>void;onHistory:()=>void}){
 const tiles=[{tone:"build",title:"Build a Test",detail:"Custom practice",href:"/practice/build-test",Icon:SlidersHorizontal},{tone:"mocks",title:"Mock Tests",detail:"Exam-style tests",href:"#full-length-mocks",Icon:ClipboardList},{tone:"pyq",title:"PYQs",detail:"Previous year questions",href:"#pyqs",Icon:BookOpen},{tone:"history",title:"Test History",detail:"Review your attempts",href:"",Icon:History}];
 return <div className={s.mobilePractice}>
  <section className={s.mobileHero} aria-label="Practice Centre"><div className={s.mobileHeroCopy}><h1>Practice Centre</h1><p>Every question counts.</p><span className={s.mobileExam}>UGC NET</span></div>
   <svg className={s.mobileHeroArt} viewBox="0 0 155 96" preserveAspectRatio="xMaxYMid slice" aria-hidden="true"><g fill="none" stroke="#c1caff" opacity=".13">{Array.from({length:11},(_,i)=><ellipse key={i} cx="153" cy="96" rx={25+i*17} ry={20+i*11}/>)}</g><g transform="translate(88 16)" fill="none" stroke="#aeb9ff" strokeWidth="1.8"><circle cx="28" cy="30" r="26" opacity=".5"/><circle cx="28" cy="30" r="18"/><circle cx="28" cy="30" r="9"/><path d="M28 30L53 5M42 5H53V16" stroke="#ffd36b" strokeWidth="3" strokeLinecap="round"/></g></svg>
  </section>
  <h2 className={s.mobilePracticeTitle}>Choose your practice</h2>
  <div className={s.mobileBento}>{tiles.map(({tone,title,detail,href,Icon})=>{const content=<><span className={s.mobileTileIcon}><Icon size={20} aria-hidden="true"/></span><ArrowUpRight className={s.mobileTileArrow} size={16} aria-hidden="true"/><TileArt tone={tone}/><span className={s.mobileTileCopy}><strong>{title}</strong><small>{detail}</small></span></>;return tone==="history"?<button type="button" key={tone} className={s.mobileTile} data-tone={tone} onClick={onHistory}>{content}</button>:tone==="build"?<Link key={tone} className={s.mobileTile} data-tone={tone} href={href}>{content}</Link>:<a key={tone} className={s.mobileTile} data-tone={tone} href={href} onClick={()=>onNavigate(tone==="mocks"?"mocks":"pyq")}>{content}</a>})}</div>
 </div>;
}
function LatestAttempt({row,date}:{row:PracticeHistoryItem;date:string}){
 const counts=[{label:"Correct",value:row.correct,color:"#15803d"},{label:"Incorrect",value:row.incorrect,color:"#b91c1c"},{label:"Skipped",value:row.skipped,color:"#92400e"}];
 const known=counts.every(x=>x.value!==null&&x.value>=0),total=known?counts.reduce((a,x)=>a+(x.value??0),0):0;
 const accuracy=row.accuracy!==null&&row.accuracy>=0&&row.accuracy<=100&&(row.correct??0)+(row.incorrect??0)>0?compactNumber(row.accuracy)+"% accuracy":null;
 return <Link className={s.mobileLatest} href={"/practice/result?"+new URLSearchParams({attempt:row.id}).toString()} aria-label={"View performance report for "+row.title}>
  <div className={s.mobileLatestTop}><span className={s.mobileLatestScore}><strong>{compactNumber(row.score)}</strong>{row.maxScore!==null&&<small>/{compactNumber(row.maxScore)}</small>}</span><span className={s.mobileLatestCopy}><strong>{row.title}</strong><small>{date}{accuracy?" · "+accuracy:""}</small></span><span className={s.mobileLatestArrow}><ArrowRight size={17} aria-hidden="true"/></span></div>
  {known&&total>0&&<div className={s.mobileLatestBar} aria-hidden="true">{counts.map(x=><i key={x.label} style={{background:x.color,width:((x.value??0)/total*100)+"%"}}/>)}</div>}
  {known&&<div className={s.mobileLatestCounts}>{counts.map(x=><span key={x.label}><b style={{color:x.color}}>{compactNumber(x.value)}</b> {x.label}</span>)}</div>}
 </Link>;
}
function PracticeHistory({ctx,onNavigate}:{ctx:Context;onNavigate:(view:"mocks"|"pyq")=>void}){
 const [expanded,setExpanded]=useState(false),[page,setPage]=useState(0),[rows,setRows]=useState<PracticeHistoryItem[]>([]),[more,setMore]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 useEffect(()=>{let active=true;setLoading(true);setError(false);const size=expanded?10:2,offset=expanded?page*size:0;
  void(async()=>{const db=createSupabaseBrowserClient();
   const {data,error}=await db.from("test_attempts").select("id,submitted_at,score,max_score,accuracy,correct_count,incorrect_count,unanswered_count,tests!inner(title,mode,exam_id,test_category)").eq("student_id",ctx.studentId).eq("tests.mode","practice").eq("tests.exam_id",ctx.examId).in("status",["submitted","auto_submitted"]).not("submitted_at","is",null).order("submitted_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+size);
   if(error)throw error;
   if(!active)return;
   const items=data||[];setMore(items.length>size);
   setRows(items.slice(0,size).map((a:any)=>{const test=Array.isArray(a.tests)?a.tests[0]:a.tests;const mock=test?.test_category==="full_length";return {id:a.id,title:test?.title||"Completed practice",type:mock?"Full-length mock":"Practice test",mock,date:a.submitted_at,score:finiteNumber(a.score),maxScore:finiteNumber(a.max_score),accuracy:finiteNumber(a.accuracy),correct:finiteNumber(a.correct_count),incorrect:finiteNumber(a.incorrect_count),skipped:finiteNumber(a.unanswered_count)};}));
  })().catch(()=>{if(active){setError(true);setRows([]);setMore(false);}}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[ctx.studentId,ctx.examId,expanded,page,retry]);
 const toggle=()=>{setLoading(true);setPage(0);setExpanded(v=>!v)};
 const formatDate=(date:string)=>{const value=new Date(date);return Number.isFinite(value.getTime())?new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Kolkata"}).format(value):"—"};
 const historyRef=useRef<HTMLElement>(null);
 const openHistory=()=>{if(!expanded){setLoading(true);setPage(0);setExpanded(true)}requestAnimationFrame(()=>historyRef.current?.scrollIntoView({block:"start",behavior:"auto"}))};
 const compact=!expanded&&!loading&&!error&&rows.length>0;
 return <><MobilePractice onNavigate={onNavigate} onHistory={openHistory}/>
 <section ref={historyRef} className={s.history} data-compact={compact} aria-labelledby="practice-history-heading">
  <div className={s.sectionHeading}><h2 id="practice-history-heading"><span className={s.bannerDesktop}>{expanded?"Practice history":"Recent practice"}</span><span className={s.bannerMobile}>{expanded?"Practice history":"Latest attempt"}</span></h2>{(expanded||more)&&<button type="button" className={`${s.historyLink} ${s.desktopHistoryLink}`} onClick={toggle} disabled={loading} aria-expanded={expanded}>{expanded?"Show recent":"View all results"}<ChevronRight size={15} aria-hidden="true"/></button>}{(expanded||rows.length>0)&&<button type="button" className={`${s.historyLink} ${s.mobileHistoryLink}`} onClick={toggle} disabled={loading} aria-expanded={expanded}>{expanded?"Show latest":"History"}<ChevronRight size={15} aria-hidden="true"/></button>}</div>
  {compact&&<LatestAttempt row={rows[0]} date={formatDate(rows[0].date)}/>}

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
 </section></>;
}
type DynamicMock={id:string;title:string;description:string|null;exam_id:string;exam_name:string;subject_name:string|null;stage_name:string;question_count:number;duration_seconds:number;total_marks:number;max_attempts:number|null;show_solutions:boolean;attempts:number;previous_score:number|null;previous_max_score:number|null;has_active_attempt:boolean};
function MockList({ctx}:{ctx:Context}){
 const router=useRouter(),lock=useRef(false);
 const [type,setType]=useState("full"),[filter,setFilter]=useState("all"),[examFilter,setExamFilter]=useState("all"),[stageFilter,setStageFilter]=useState("all"),[tests,setTests]=useState<DynamicMock[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState("");
 useEffect(()=>{let active=true;setLoading(true);setError("");setTests([]);void(async()=>{const db=createSupabaseBrowserClient();const {data,error}=await db.rpc("student_list_full_length_tests");if(error)throw error;if(active)setTests((Array.isArray(data)?data:[]) as DynamicMock[])})().catch(()=>{if(active)setError("Mocks could not be loaded. Please refresh and try again.")}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[ctx.studentId]);
 async function start(test:DynamicMock){if(lock.current)return;lock.current=true;setBusy(test.id);setError("");try{const {data,error}=await createSupabaseBrowserClient().rpc("student_start_full_length_test",{p_test_id:test.id});if(error||!data?.test_id||!data?.attempt_id)throw Error(error?.message||"Unable to start test");router.push("/practice/session?"+new URLSearchParams({test:data.test_id,attempt:data.attempt_id,minutes:String(Math.ceil(Number(data.duration_seconds)/60))}));}catch(e:any){setError(e?.message||"Could not start this mock. Please try again.");lock.current=false;setBusy("");}}
 const exams=[...new Map(tests.map(t=>[t.exam_id,t.exam_name])).entries()],stages=[...new Set(tests.filter(t=>examFilter==="all"||t.exam_id===examFilter).map(t=>t.stage_name))];
 const filtered=tests.filter(t=>(examFilter==="all"||t.exam_id===examFilter)&&(stageFilter==="all"||t.stage_name===stageFilter)&&(filter==="all"||(filter==="attempted"?t.attempts>0:!t.attempts)));
 return <>
 <div className={s.tabs} role="group" aria-label="Mock type">{[{id:"full",name:"Full-length"},{id:"p1",name:"Paper 1"},{id:"p2",name:"Paper 2"}].map(t=><button key={t.id} type="button" disabled={!!busy} aria-pressed={type===t.id} onClick={()=>{setType(t.id);setFilter("all")}}>{t.name}</button>)}</div>
 <section className={s.mockHero}><h2>{type==="full"?"Full-Length Mock Tests":type==="p1"?"Paper 1 Practice":(ctx.preferred?.name||"Paper 2")+" Practice"}</h2>{type==="full"?<p>Actual exam-stage patterns, marking and duration are shown on each published mock.</p>:<small>UGC NET · Suggested paper-wise practice format</small>}</section>
 {error&&<div className={s.error} role="alert">{error}</div>}
 {type!=="full"?<div className={s.empty}>Use <Link href={"/practice/build-test?paper="+(type==="p1"?"PAPER_1":"PAPER_2")} className={s.secondary}>Build Your Test <ArrowRight size={16}/></Link> to practise this UGC NET paper.</div>:loading?<div className={s.empty} role="status">Loading published mocks…</div>:<>
 <div className={s.filter}><label htmlFor="mock-exam">Exam</label><select id="mock-exam" disabled={!!busy} value={examFilter} onChange={e=>{setExamFilter(e.target.value);setStageFilter("all")}}><option value="all">All enrolled exams</option>{exams.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></div>
 {stages.length>1&&<div className={s.filter}><label htmlFor="mock-stage">Stage</label><select id="mock-stage" disabled={!!busy} value={stageFilter} onChange={e=>setStageFilter(e.target.value)}><option value="all">All stages</option>{stages.map(st=> <option key={st} value={st}>{st}</option>)}</select></div>}
 <div className={s.filter}><label htmlFor="mock-status">Published mocks</label><select id="mock-status" disabled={!!busy} value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All mocks</option><option value="attempted">Attempted</option><option value="unattempted">Not attempted</option></select></div>
 <div className={s.list}>{filtered.length?filtered.map(t=>{const limited=t.max_attempts!=null&&t.attempts>=t.max_attempts&&!t.has_active_attempt;return <article key={t.id} className={s.row}><span className={s.rowIcon}><ClipboardList size={22}/></span><div className={s.rowCopy}><h3>{t.title}</h3><p>{[t.exam_name,t.stage_name,t.subject_name].filter(Boolean).join(" · ")}</p><p>{t.question_count} Qs · {Math.ceil(t.duration_seconds/60)} min · {t.total_marks} marks</p><p>{t.max_attempts==null?"Unlimited attempts":t.attempts+"/"+t.max_attempts+" attempts used"} · {t.show_solutions?"Solutions available":"Solutions hidden"}</p>{t.previous_score!=null&&<p className={s.score}>Previous score: {t.previous_score}/{t.previous_max_score??"—"}</p>}</div><button type="button" className={t.attempts?s.secondary:s.primary} disabled={!!busy||limited} onClick={()=>void start(t)}>{busy===t.id?"Preparing…":limited?"Limit reached":t.has_active_attempt?"Continue":t.attempts?"Reattempt":"Start test"}</button></article>}):!error&&<div className={s.empty}>{tests.length?"No mocks match this filter.":<>No published full-length mocks are available for your exam profile. Check your <Link href="/profile">profile</Link>.</>}</div>}</div>
 </>}
 </>;
}

type FixedPyq={id:string;title:string;pyq_year:number;pyq_session:string|null;pyq_shift:string|null;duration_seconds:number;total_marks:number};
function FixedPyqPapers({ctx,paperId,subjectId}:{ctx:Context;paperId:string;subjectId:string}){
 const router=useRouter(),lock=useRef(false);const [items,setItems]=useState<FixedPyq[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState("");
 useEffect(()=>{let active=true;setItems([]);setLoading(true);setError("");void(async()=>{const db=createSupabaseBrowserClient();const {data,error}=await db.from("tests").select("id,title,pyq_year,pyq_session,pyq_shift,duration_seconds,total_marks").eq("exam_id",ctx.examId).eq("paper_id",paperId).eq("subject_id",subjectId).eq("status","published").eq("mode","practice").not("pyq_year","is",null).order("pyq_year",{ascending:false}).order("published_at",{ascending:false});if(error)throw error;if(active)setItems((data||[]) as FixedPyq[])})().catch(()=>{if(active)setError("Published papers could not be loaded.")}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[ctx.examId,paperId,subjectId]);
 async function start(t:FixedPyq){if(lock.current)return;lock.current=true;setBusy(t.id);setError("");try{const {data,error}=await createSupabaseBrowserClient().rpc("student_start_fixed_pyq",{p_test_id:t.id});if(error||!data?.attempt_id||!data?.test_id)throw Error(error?.message||"Paper unavailable");router.push("/practice/session?"+new URLSearchParams({test:data.test_id,attempt:data.attempt_id,minutes:String(Math.ceil(Number(data.duration_seconds)/60))}));}catch(e:any){setError(e?.message||"Could not start this paper.");lock.current=false;setBusy("")}}
 return <section><div className={s.sectionHeading}><h2>Original exam papers</h2></div><p className={s.note}>Attempt the fixed paper in its original uploaded question order.</p>{error&&<div className={s.error} role="alert">{error}</div>}{loading?<p className={s.note}>Loading published papers…</p>:items.length?<div className={s.list}>{items.map(t=><article className={s.row} key={t.id}><span className={s.rowIcon} data-tone="pyq"><CalendarDays size={22}/></span><div className={s.rowCopy}><h3>{t.title}</h3><p>{[t.pyq_year,t.pyq_session,t.pyq_shift].filter(Boolean).join(" · ")} · {Math.ceil(t.duration_seconds/60)} min · {t.total_marks} marks</p></div><button className={s.primary} disabled={!!busy} onClick={()=>void start(t)}>{busy===t.id?"Starting…":"Attempt paper"}</button></article>)}</div>:!error&&<div className={s.empty}>No original papers published for this subject yet.</div>}</section>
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
  {mode==="year"&&chosen&&subject&&<FixedPyqPapers key={chosen.id+"|"+subject.id} ctx={ctx} paperId={chosen.id} subjectId={subject.id}/>}
  {error&&<div className={s.error} role="alert">{error}</div>}
  {!subject?<div className={s.empty}>Choose your subject in <Link href="/profile">your profile</Link>.</div>:loading?<div className={s.empty} role="status">Loading PYQs…</div>:!error&&<>
   {mode==="year"&&years.length>0&&<p className={s.note}>Additional year groups from the approved question bank. Fixed original papers are shown separately above.</p>}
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
 const mobileHome=view==="home"&&!!ctx&&!loading;
 const navigatePractice=(next:"mocks"|"pyq")=>{setView(next);window.scrollTo(0,0)};
 return <PracticeShell><main className={`${s.main} ${mobileHome?s.mobilePracticeMain:""}`}>
  {view!=="home"&&<button type="button" className={s.back} style={{border:0,background:"transparent",cursor:"pointer",padding:0}} onClick={back}><ArrowLeft size={17}/>Practice Centre</button>}
  <div className={`${s.heading} ${mobileHome?s.homeHeading:""}`}><h1>{view==="home"?"Practice Centre":view==="mocks"?"Mock Tests":"Previous Year Questions"}</h1><span className={s.exam}><GraduationCap size={18}/>UGC NET{ctx?.preferred?" · "+ctx.preferred.name:""}</span></div>
  {error&&<div className={s.error} role="alert">{error} <button type="button" className={s.secondary} onClick={()=>window.location.reload()}>Retry</button></div>}
  {loading?<MockMasterLoading variant="builder" title="Preparing your practice centre…"/>:ctx&&(view==="home"?<>
   <div className={s.desktopPractice}><PreparationBanner/>
   <div className={`${s.sectionHeading} ${s.chooseHeading}`}><h2>Choose your practice</h2></div>
   <div className={s.cards}>{features.map(({tone,title,description,detail,action,href,Icon})=>{const content=<><span className={s.featureIcon}><Icon size={25} aria-hidden="true"/></span><div className={s.copy}><h2>{title}</h2><p>{description}</p><span className={s.mobileDetail}>{tone==="pyq"?"Year-wise · Unit-wise":detail}</span></div><span className={s.features}>{detail}</span><span className={s.action}>{action}<ArrowRight size={17} aria-hidden="true"/></span><ChevronRight className={s.mobileChevron} size={18} aria-hidden="true"/></>;return tone==="build"?<Link key={tone} className={s.feature} data-tone={tone} href={href}>{content}</Link>:<a key={tone} className={s.feature} data-tone={tone} href={href} onClick={()=>{setView(tone==="mocks"?"mocks":"pyq");window.scrollTo(0,0)}}>{content}</a>})}</div>
   </div><PracticeHistory ctx={ctx} onNavigate={navigatePractice}/>
  </>:view==="mocks"?<MockList ctx={ctx}/>:<PyqList ctx={ctx}/>)}
  <footer className={`${s.footer} ${mobileHome?s.desktopFooter:""}`}>Mock Buddy · Practice. Improve. Achieve.</footer>{mobileHome&&<footer className={s.mobileFooter}>A Buddy for Every Attempt.</footer>}
 </main></PracticeShell>;
}
