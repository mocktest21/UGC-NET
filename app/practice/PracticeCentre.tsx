"use client";
import {recordFeature} from "@/lib/student/feature-usage";
import {SearchField,MatchText,MobileGlassFilters,useFilterMotion} from "@/components/ui/FilterInteractions";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {useEffect,useRef,useState} from "react";
import {ArrowLeft,ArrowRight,BookOpen,CalendarDays,ChevronRight,ClipboardList,GraduationCap,History,SlidersHorizontal,CheckCircle2,Clock,FileText,Target,RotateCcw,Play,X} from "lucide-react";
import {readNavigationPracticeContext,paperLabel,type WorkspaceExam,type WorkspacePaper} from "@/lib/student/exam-workspace";
import {verifiedStudentForRead} from "@/lib/student/navigation-cache";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import PracticeShell from "./PracticeShell";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import s from "./practice-centre.module.css";

type Paper=WorkspacePaper & {label:string};
type Subject={id:string;paper_id:string;name:string};
type Context={examId:string;examCode:string;examName:string;studentId:string;papers:Paper[];subjects:Subject[];preferred:Subject|null;stages:WorkspaceExam["stages"]};
type Group={id:string;name:string;count:number};
const features=[
 {tone:"build",title:"Build Your Test",description:"Practise what you need.",detail:"Paper · Units · Source · Time",action:"Create test",href:"/practice/build-test",Icon:SlidersHorizontal},
 {tone:"mocks",title:"Mock Tests",description:"Experience exam-style tests.",detail:"Full-length · Paper-wise",action:"Explore mocks",href:"#full-length-mocks",Icon:ClipboardList},
 {tone:"pyq",title:"PYQs",description:"Learn from past examinations.",detail:"Original papers · Year-wise",action:"Practise PYQs",href:"#pyqs",Icon:BookOpen}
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
function MobilePractice({onNavigate,onHistory,examName}:{examName:string;onNavigate:(view:"mocks"|"pyq")=>void;onHistory:()=>void}){
 const tiles=[{tone:"build",title:"Build a Test",detail:"Custom practice",action:"Create test",href:"/practice/build-test",Icon:SlidersHorizontal},{tone:"mocks",title:"Mock Tests",detail:"Exam-style tests",action:"Explore mocks",href:"#full-length-mocks",Icon:ClipboardList},{tone:"pyq",title:"PYQs",detail:"Previous year papers",action:"View papers",href:"#pyqs",Icon:BookOpen},{tone:"history",title:"Test History",detail:"Review your attempts",action:"View history",href:"",Icon:History}];
 return <div className={s.mobilePractice}>
  <section className={s.mobileHero} aria-label="Practice Centre"><div className={s.mobileHeroCopy}><h1>Practice Centre</h1><p>Every question counts.</p><span className={s.mobileExam}>{examName}</span></div>
   <svg className={s.mobileHeroArt} viewBox="0 0 155 96" preserveAspectRatio="xMaxYMid slice" aria-hidden="true"><g fill="none" stroke="#c1caff" opacity=".13">{Array.from({length:11},(_,i)=><ellipse key={i} cx="153" cy="96" rx={25+i*17} ry={20+i*11}/>)}</g><g transform="translate(88 16)" fill="none" stroke="#aeb9ff" strokeWidth="1.8"><circle cx="28" cy="30" r="26" opacity=".5"/><circle cx="28" cy="30" r="18"/><circle cx="28" cy="30" r="9"/><path d="M28 30L53 5M42 5H53V16" stroke="#ffd36b" strokeWidth="3" strokeLinecap="round"/></g></svg>
  </section>
  <h2 className={s.mobilePracticeTitle}>Choose your practice</h2>
  <div className={s.mobileBento}>{tiles.map(({tone,title,detail,action,href,Icon})=>{const content=<><span className={s.mobileTileBody}><span className={s.mobileTileIcon} data-mb-card-icon><Icon size={22} strokeWidth={1.75} aria-hidden="true"/></span><span className={s.mobileTileCopy}><strong>{title}</strong><small>{detail}</small></span></span><span className={s.mobileTileAction}><span>{action}</span><span className={s.mobileTileActionArrow} data-mb-card-arrow><ArrowRight size={16} aria-hidden="true"/></span></span></>;return tone==="history"?<button type="button" key={tone} className={s.mobileTile} data-mb-card data-mb-ripple="on" data-tone={tone} onClick={onHistory}>{content}</button>:tone==="build"?<Link key={tone} className={s.mobileTile} data-mb-card data-mb-ripple="on" data-tone={tone} href={href}>{content}</Link>:<a key={tone} className={s.mobileTile} data-mb-card data-mb-ripple="on" data-tone={tone} href={href} onClick={()=>onNavigate(tone==="mocks"?"mocks":"pyq")}>{content}</a>})}</div>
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
const historyDate=(date:string)=>{const value=new Date(date);return Number.isFinite(value.getTime())?new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Kolkata"}).format(value):"—"};
function historyRow(a:any):PracticeHistoryItem{
 const test=Array.isArray(a.tests)?a.tests[0]:a.tests;const pyq=test?.pyq_year!=null,mock=!pyq&&test?.test_category==="full_length";
 return {id:a.id,title:test?.title||"Completed practice",type:pyq?"Previous year paper":mock?"Full-length mock":"Practice test",mock,date:a.submitted_at,score:finiteNumber(a.score),maxScore:finiteNumber(a.max_score),accuracy:finiteNumber(a.accuracy),correct:finiteNumber(a.correct_count),incorrect:finiteNumber(a.incorrect_count),skipped:finiteNumber(a.unanswered_count)};
}
// Narrow the untyped PostgREST builder at this boundary. Reassigning its
// recursive relation-filter generics triggers TS2589 during the production build.
type HistoryQuery={
 not(column:string,operator:string,value:null):HistoryQuery;
 is(column:string,value:null):HistoryQuery;
 eq(column:string,value:string):HistoryQuery;
 ilike(column:string,pattern:string):HistoryQuery;
 gte(column:string,value:string):HistoryQuery;
 order(column:string,options:{ascending:boolean}):HistoryQuery;
 range(from:number,to:number):PromiseLike<{data:unknown[]|null;error:unknown}>;
};
function practiceHistoryQuery(ctx:Context):HistoryQuery{
 const query=createSupabaseBrowserClient().from("test_attempts").select("id,submitted_at,score,max_score,accuracy,correct_count,incorrect_count,unanswered_count,tests!inner(title,mode,exam_id,test_category,pyq_year)").eq("student_id",ctx.studentId).eq("tests.mode","practice").eq("tests.exam_id",ctx.examId).in("status",["submitted","auto_submitted"]).not("submitted_at","is",null);
 return query as unknown as HistoryQuery;
}
function PracticeHistory({ctx,onNavigate,onHistory}:{ctx:Context;onNavigate:(view:"mocks"|"pyq")=>void;onHistory:()=>void}){
 const [rows,setRows]=useState<PracticeHistoryItem[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 useEffect(()=>{let active=true;setLoading(true);setError(false);
  void(async()=>{const {data,error}=await practiceHistoryQuery(ctx).order("submitted_at",{ascending:false}).order("id",{ascending:false}).range(0,1);
   if(error)throw error;if(active)setRows((data||[]).map(historyRow));
  })().catch(()=>{if(active){setError(true);setRows([])}}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[ctx.studentId,ctx.examId,retry]);
 const compact=!loading&&!error&&rows.length>0;
 return <><MobilePractice onNavigate={onNavigate} onHistory={onHistory} examName={ctx.examName}/>
 <section className={s.history} data-compact={compact} aria-labelledby="practice-history-heading">
  <div className={s.sectionHeading}><h2 id="practice-history-heading"><span className={s.bannerDesktop}>Recent practice</span><span className={s.bannerMobile}>Latest attempt</span></h2><button type="button" className={s.historyLink} onClick={onHistory}>All history <ChevronRight size={15} aria-hidden="true"/></button></div>
  {compact&&<LatestAttempt row={rows[0]} date={historyDate(rows[0].date)}/>}
  <div className={s.historyPanel} aria-busy={loading}>
   {loading?<div className={s.historyEmpty} role="status"><span className={s.historyEmptyIcon}><History size={24} aria-hidden="true"/></span><div className={s.historyEmptyCopy}><p>Loading practice history…</p></div></div>:error?<div className={s.historyEmpty} role="alert"><div className={s.historyEmptyCopy}><p>Practice history is temporarily unavailable.</p></div><button type="button" className={s.historyLink} onClick={()=>setRetry(n=>n+1)}>Retry</button></div>:rows.length===0?<div className={s.historyEmpty}><span className={s.historyEmptyIcon}><History size={24} aria-hidden="true"/></span><div className={s.historyEmptyCopy}><strong>Your preparation journey starts here.</strong><p>Your completed tests and scores will appear here.</p></div><Link className={s.primary} href="/practice/build-test">Create first test <ArrowRight size={16}/></Link></div>:<>
    <div className={s.historyHeader} aria-hidden="true"><span>TEST</span><span>TYPE</span><span>DATE</span><span>SCORE</span><span/></div>
    {rows.map(row=><Link key={row.id} href={"/practice/result?"+new URLSearchParams({attempt:row.id}).toString()} className={s.historyRow} aria-label={"View result for "+row.title+(row.score!==null&&row.maxScore!==null?", score "+row.score+" out of "+row.maxScore:"")}>
     <span className={s.historyName}><span className={s.historyIcon} data-mock={row.mock}><ClipboardList size={18} aria-hidden="true"/></span><span className={s.historyText}><strong>{row.title}</strong><small className={s.historyMobileType}>{row.type} · {historyDate(row.date)}</small></span></span>
     <span className={s.historyType}>{row.type}</span><span className={s.historyDate}>{historyDate(row.date)}</span><strong className={s.historyScore}>{row.score!==null&&row.maxScore!==null?row.score+"/"+row.maxScore:"—"}</strong><span className={s.historyResult}><span>View result</span><ChevronRight size={16} aria-hidden="true"/></span>
    </Link>)}
   </>}
  </div>
 </section></>;
}
type HistoryCategory="all"|"practice"|"mocks"|"pyq";
function HistoryView({ctx}:{ctx:Context}){
 const [category,setCategory]=useState<HistoryCategory>("all"),[query,setQuery]=useState(""),[search,setSearch]=useState(""),[dateRange,setDateRange]=useState("all"),[order,setOrder]=useState("latest"),[page,setPage]=useState(0),[rows,setRows]=useState<PracticeHistoryItem[]>([]),[more,setMore]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 const top=useRef<HTMLDivElement>(null);
 const pendingSearch=query.trim()!==search;
 useEffect(()=>{const timer=window.setTimeout(()=>{setPage(0);setSearch(query.trim())},250);return()=>window.clearTimeout(timer)},[query]);
 useEffect(()=>{let active=true;setLoading(true);setError(false);const size=20,offset=page*size;
  void(async()=>{
   let q=practiceHistoryQuery(ctx);
   if(category==="pyq")q=q.not("tests.pyq_year","is",null);
   else if(category==="mocks")q=q.is("tests.pyq_year",null).eq("tests.test_category","full_length");
   else if(category==="practice")q=q.is("tests.pyq_year",null).eq("tests.test_category","regular");
   if(search)q=q.ilike("tests.title","%"+search.replace(/[\\%_*]/g,ch=>"\\"+ch)+"%");
   if(dateRange!=="all")q=q.gte("submitted_at",new Date(Date.now()-Number(dateRange)*86400000).toISOString());
   const ascending=order==="oldest";
   const {data,error}=await q.order("submitted_at",{ascending}).order("id",{ascending}).range(offset,offset+size);
   if(error)throw error;if(!active)return;
   const items=data||[];setRows(items.slice(0,size).map(historyRow));setMore(items.length>size);
  })().catch(()=>{if(active){setError(true);setRows([]);setMore(false)}}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[ctx.studentId,ctx.examId,category,search,dateRange,order,page,retry]);
 const reset=()=>{setQuery("");setSearch("");setCategory("all");setDateRange("all");setOrder("latest");setPage(0)};
 const controls=<><select aria-label="History date range" value={dateRange} onChange={e=>{setDateRange(e.target.value);setPage(0)}}><option value="all">All dates</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select><select aria-label="Sort history" value={order} onChange={e=>{setOrder(e.target.value);setPage(0)}}><option value="latest">Latest first</option><option value="oldest">Oldest first</option></select></>;
 const groups=new Map<string,PracticeHistoryItem[]>();for(const row of rows){const day=historyDate(row.date);const items=groups.get(day)||[];items.push(row);groups.set(day,items)}
 const filtered=!!query||category!=="all"||dateRange!=="all"||order!=="latest";
 const busy=loading||pendingSearch;
 useFilterMotion("[data-mb-history-list]",JSON.stringify([category,search,dateRange,order,page]),!busy&&!error);
 const move=(next:number)=>{setLoading(true);setPage(next);top.current?.scrollIntoView({block:"start",behavior:"auto"})};
 return <section className={s.historyView} aria-label="Test history"><div ref={top} className={s.historyControls}>
  <div className={s.historyCategories} role="group" aria-label="Test category">{([["all","All"],["practice","Practice"],["mocks","Mocks"],["pyq","PYQs"]] as const).map(([value,label])=><button key={value} type="button" aria-pressed={category===value} onClick={()=>{setCategory(value);setPage(0)}}>{label}</button>)}</div>
  <div className={s.historyFilters}><SearchField value={query} onChange={setQuery} label="Search test history" placeholder="Search history"/><div className="mb-filter-desktop">{controls}{filtered&&<button type="button" className={s.historyLink} onClick={reset}>Reset</button>}</div><MobileGlassFilters count={Number(dateRange!=="all")+Number(order!=="latest")} onReset={reset} summary={busy?"Loading history":error?"History unavailable":rows.length+" attempts on this page"}>{controls}</MobileGlassFilters></div>
 </div>
 <div className={s.historyGroups} data-mb-history-list aria-busy={busy}>
  {busy?<div className={s.historyStatus} role="status">Loading test history…</div>:error?<div className={s.historyStatus} role="alert">Test history is temporarily unavailable. <button type="button" className={s.historyLink} onClick={()=>setRetry(n=>n+1)}>Retry</button></div>:rows.length===0?<div className={s.historyStatus}><strong>No matching attempts</strong><p>{filtered?"Try another category or reset the filters.":"Your completed practice tests will appear here."}</p>{filtered&&<button type="button" className={s.historyLink} onClick={reset}>Reset filters</button>}</div>:Array.from(groups.entries()).map(([day,items])=><section key={day} className={s.historyDay}><header className={s.historyDayHeading}><h2>{day}</h2><small>{items.length} {items.length===1?"attempt":"attempts"}</small></header><div className={s.historyDayCard}>{items.map(row=><Link key={row.id} className={s.historyEliteRow} href={"/practice/result?"+new URLSearchParams({attempt:row.id}).toString()} aria-label={"View result for "+row.title+(row.score!==null&&row.maxScore!==null?", score "+row.score+" out of "+row.maxScore:"")}><span className={s.historyEliteTitle}><strong><MatchText text={row.title} query={search}/></strong><small>{row.type}</small></span><span className={s.historyEliteScore}><strong>{compactNumber(row.score)}{row.maxScore!==null&&<small>/{compactNumber(row.maxScore)}</small>}</strong><small>Score</small></span><span className={s.historyEliteAction} aria-hidden="true"><ArrowRight size={17}/></span></Link>)}</div></section>)}
 </div>
 {!busy&&!error&&(page>0||more)&&<div className={s.historyViewPager}><button type="button" disabled={page===0} onClick={()=>move(Math.max(0,page-1))}>Previous</button><span>Page {page+1}</span><button type="button" disabled={!more} onClick={()=>move(page+1)}>Next</button></div>}
 </section>
}
type DynamicMock={id:string;paper_scope_id?:string|null;title:string;description:string|null;exam_id:string;exam_name:string;subject_name:string|null;stage_name:string;question_count:number;duration_seconds:number;total_marks:number;max_attempts:number|null;show_solutions:boolean;attempts:number;previous_score:number|null;previous_max_score:number|null;has_active_attempt:boolean};
// Sort numbered mocks by their real title number, not upload time or string order.
const mockTitleCollator=new Intl.Collator("en",{numeric:true,sensitivity:"base"});
function mockSequenceNumber(title:string):number|null{
 const match=title.match(/\bmock\s*test\s*[-#:]?\s*(\d+)\b/i);
 if(!match)return null;
 const n=Number(match[1]);return Number.isSafeInteger(n)?n:null;
}
function compareMockSequence(a:DynamicMock,b:DynamicMock){
 const x=mockSequenceNumber(a.title),y=mockSequenceNumber(b.title);
 if(x!==null&&y!==null&&x!==y)return x-y;
 if(x!==null&&y===null)return -1;
 if(x===null&&y!==null)return 1;
 return mockTitleCollator.compare(a.title,b.title)||a.id.localeCompare(b.id);
}
// Use the actual UGC NET Paper 1 ID, independent of paper list order.
function defaultMockPaper(ctx:Context):string{
 return ctx.examCode==="UGC_NET"?(ctx.papers.find(p=>p.code==="PAPER_1")?.id||ctx.papers.find(p=>/^paper\s*1$/i.test(p.name.trim()))?.id||"full"):"full";
}
// Approved mobile catalogue: M2.1 hero, F4.5 filters and C1 cards.
function MobileMockCatalogue({ctx,tests,loading,busy,error,onStart}:{ctx:Context;tests:DynamicMock[];loading:boolean;busy:string;error:string;onStart:(test:DynamicMock)=>Promise<void>}){
 const ugc=ctx.examCode==="UGC_NET";
 const [scope,setScope]=useState(()=>ugc?defaultMockPaper(ctx):(ctx.stages[0]?.name||"all"));
 const [query,setQuery]=useState(""),[status,setStatus]=useState("all"),[order,setOrder]=useState("sequence");
 const [draftStatus,setDraftStatus]=useState("all"),[draftOrder,setDraftOrder]=useState("sequence");
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  const media=window.matchMedia("(max-width:700px)");
  const resize=()=>{if(!media.matches&&dialog.current?.open)dialog.current.close()};
  media.addEventListener("change",resize);return()=>media.removeEventListener("change",resize);
 },[]);
 const tabs=ugc?[...ctx.papers.map(p=>({id:p.id,label:p.label})),{id:"full",label:"Combined"}]:[...new Set([...ctx.stages.map(st=>st.name),...tests.map(t=>t.stage_name).filter(Boolean)])].map(name=>({id:name,label:name}));
 const effectiveScope=tabs.some(t=>t.id===scope)?scope:(tabs[0]?.id||"all");
 const selectedLabel=tabs.find(t=>t.id===effectiveScope)?.label;
 const scoped=tests.filter(t=>ugc?(effectiveScope==="full"?!t.paper_scope_id:t.paper_scope_id===effectiveScope):(effectiveScope==="all"||t.stage_name===effectiveScope));
 const needle=query.trim().toLowerCase();
 const filtered=scoped.filter(t=>(status==="all"||(status==="attempted"?t.attempts>0:!t.attempts))&&(!needle||[t.title,t.exam_name,t.stage_name,t.subject_name].filter(Boolean).join(" ").toLowerCase().includes(needle)));
 // Default: test number sequence. The RPC preserves publication order for optional date sorting.
 const visible=order==="sequence"?[...filtered].sort(compareMockSequence):order==="oldest"?[...filtered].reverse():filtered;
 const filterCount=Number(status!=="all")+Number(order!=="sequence");
 const filterLabels=[{id:"all",label:"All"},{id:"unattempted",label:"Not attempted"},{id:"attempted",label:"Attempted"}];
 const statusLabel=filterLabels.find(x=>x.id===status)?.label;
 useFilterMotion("[data-mb-mobile-mock-list]",JSON.stringify([effectiveScope,query,status,order]),!loading&&!error);
 const reset=()=>{setQuery("");setStatus("all");setOrder("sequence")};
 return <section className={s.mobileMockCatalogue} aria-label="Mock test catalogue">
  <section className={s.mobileMockHero}>
   <div className={s.mobileMockHeroTop}>
    <div className={s.mobileMockHeroCopy}><h1>Mock Tests</h1><p><GraduationCap size={16} aria-hidden="true"/><span>{ctx.examName}{ctx.preferred?" · "+ctx.preferred.name:""}</span></p></div>
    <svg className={s.mobileMockArt} viewBox="0 0 100 86" aria-hidden="true">
     <defs><linearGradient id="mb-mock-paper" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff"/><stop offset="1" stopColor="#ddd5ff"/></linearGradient><linearGradient id="mb-mock-check" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#9181ff"/><stop offset="1" stopColor="#4f46e5"/></linearGradient></defs>
     <circle cx="51" cy="43" r="38" fill="#ddd6fe" opacity=".6"/><circle cx="51" cy="43" r="31" stroke="#fff" strokeWidth="1.5" fill="none"/>
     <rect x="30" y="11" width="48" height="65" rx="9" fill="#b4a6f4" transform="rotate(13 54 44)"/><rect x="18" y="6" width="49" height="65" rx="9" fill="url(#mb-mock-paper)" stroke="#c1b5f8"/><rect x="31" y="3" width="24" height="10" rx="4" fill="#8b7bea"/>
     {[26,40,54].map(y=><g key={y}><rect x="25" y={y-5} width="9" height="9" rx="2" stroke="#8f7ee8" fill="#f5f3ff"/><path d={"M27 "+(y-1)+" l2 2 l4 -5"} fill="none" stroke="#6754cf" strokeWidth="1.5"/><rect x="39" y={y-3} width="20" height="4" rx="2" fill="#b6aae7"/></g>)}
     <circle cx="72" cy="64" r="17" fill="url(#mb-mock-check)" stroke="#f5f3ff" strokeWidth="2"/><path d="M64 64 l6 6 l10 -12" stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none"/><path d="M87 16 v10 M82 21 h10 M10 70 v8 M6 74 h8" stroke="#9382ea" strokeWidth="2" strokeLinecap="round"/>
    </svg>
   </div>
   {tabs.length>0&&<div className={s.mobileMockTabs} role="group" aria-label={ugc?"Mock paper":"Examination stage"}>{tabs.map(t=><button type="button" key={t.id} aria-pressed={effectiveScope===t.id} disabled={!!busy} data-mb-ripple="on" onClick={()=>{setScope(t.id);setQuery("");setStatus("all")}}>{t.label}</button>)}</div>}
  </section>
  <h2 className={s.mobileMockHeading}>{selectedLabel?selectedLabel+" Mock Tests":"Published Mock Tests"}</h2>
  <div className={s.mobileMockToolbar}>
   <SearchField value={query} onChange={setQuery} label="Search mock tests" placeholder="Search mock tests" className={s.mobileMockSearch} disabled={!!busy}/>
   <button className={s.mobileMockFilter} type="button" aria-haspopup="dialog" aria-controls="mb-mock-filters" disabled={!!busy} data-mb-ripple="on" onClick={()=>{setDraftStatus(status);setDraftOrder(order);if(!dialog.current?.open)dialog.current?.showModal()}}><SlidersHorizontal size={17} aria-hidden="true"/> <span>Filters</span>{filterCount>0&&<b>{filterCount}</b>}</button>
  </div>
  {filterCount>0&&<div className={s.mobileMockChips}>{status!=="all"&&<button type="button" disabled={!!busy} onClick={()=>setStatus("all")} aria-label={"Remove "+statusLabel+" filter"}>{statusLabel}<X size={12}/></button>}{order!=="sequence"&&<button type="button" disabled={!!busy} onClick={()=>setOrder("sequence")} aria-label="Reset sort order">{order==="oldest"?"Oldest first":"Latest first"}<X size={12}/></button>}</div>}
  {error&&<div className={s.error} role="alert">{error}</div>}
  <div className={s.mobileMockList} data-mb-mobile-mock-list aria-busy={loading}>
   {loading?<div className={s.empty} role="status">Loading published mocks…</div>:visible.length?visible.map(t=>{
    const limited=t.max_attempts!=null&&t.attempts>=t.max_attempts&&!t.has_active_attempt;
    const attempted=t.attempts>0;
    const match=t.title.match(/^(?:UGC[\s-]*NET\s+)?(?:Paper\s*[12]\s+|Combined\s+)?Mock\s+Test\s+(\d+)\s*$/i);
    const number=match?.[1];
    const title=number?"Mock Test "+number:t.title;
    const subtitle=[t.exam_name,ugc?selectedLabel:t.stage_name,t.subject_name].filter(Boolean).join(" · ");
    const action=busy===t.id?"Preparing…":limited?"Limit reached":t.has_active_attempt?"Continue test":attempted?"Reattempt test":"Start test";
    return <article key={t.id} className={s.mobileMockCard} data-attempted={attempted} data-mb-card>
     <div className={s.mobileMockCardTop}>
      <span className={s.mobileMockNumber} data-mb-card-icon aria-hidden="true">{number&&number.length<=5?<strong>{number}</strong>:<ClipboardList size={23} strokeWidth={1.8}/>}</span>
      <div className={s.mobileMockCardCopy}><h3 title={t.title}><MatchText text={title} query={query}/></h3><p>{subtitle}</p></div>
      {(attempted||t.has_active_attempt)&&<span className={s.mobileMockAttempted} data-running={t.has_active_attempt}>{t.has_active_attempt?<Clock size={14}/>:<CheckCircle2 size={14}/>}<span>{t.has_active_attempt?"In progress":"Attempted"}</span></span>}
     </div>
     <div className={s.mobileMockMeta}><span><FileText size={15} aria-hidden="true"/>{t.question_count} Qs</span><span><Clock size={15} aria-hidden="true"/>{Math.ceil(t.duration_seconds/60)} min</span><span><Target size={15} aria-hidden="true"/>{t.total_marks} marks</span></div>
     {(t.previous_score!=null||t.max_attempts!=null||!t.show_solutions)&&<p className={s.mobileMockDetails}>{[t.previous_score!=null?"Previous score: "+t.previous_score+"/"+(t.previous_max_score??"—"):"",t.max_attempts!=null?t.attempts+"/"+t.max_attempts+" attempts used":"",!t.show_solutions?"Solutions hidden":""].filter(Boolean).join(" · ")}</p>}
     <button type="button" className={s.mobileMockAction} data-retry={attempted&&!t.has_active_attempt} data-mb-ripple="on" disabled={!!busy||limited} onClick={()=>void onStart(t)} aria-label={action+" — "+t.title}>{attempted&&!t.has_active_attempt?<RotateCcw size={16} aria-hidden="true"/>:<Play size={16} aria-hidden="true"/>}<span>{action}</span><ArrowRight size={17} aria-hidden="true" data-mb-card-arrow/></button>
    </article>
   }):!error&&<div className={s.empty}>{scoped.length?<><strong>No matching mock tests</strong><p>Try another search or reset your filters.</p><button type="button" className={s.secondary} onClick={reset}>Reset filters</button></>:<>No published mocks are available for this selection yet.</>}</div>}
  </div>
  <dialog ref={dialog} id="mb-mock-filters" className={"mb-filter-glass-dialog "+s.mobileMockDialog} aria-labelledby="mb-mock-filter-heading">
   <header><div><h2 id="mb-mock-filter-heading">Filters &amp; Sort</h2></div><button type="button" className="mb-filter-close" aria-label="Close filters" onClick={()=>dialog.current?.close()}><X size={20}/></button></header>
   <div className={s.mobileMockFilterFields}>
    <div><h3>Test status</h3><div className={s.mobileMockStatusOptions} role="group" aria-label="Test status">{filterLabels.map(x=><button key={x.id} type="button" aria-pressed={draftStatus===x.id} onClick={()=>setDraftStatus(x.id)}>{x.label}</button>)}</div></div>
    <div><h3>Sort by</h3><div className={s.mobileMockSortOptions} role="group" aria-label="Sort mock tests">{[{id:"sequence",label:"Test number ↑"},{id:"latest",label:"Latest first"},{id:"oldest",label:"Oldest first"}].map(x=><button key={x.id} type="button" aria-pressed={draftOrder===x.id} onClick={()=>setDraftOrder(x.id)}>{x.label}</button>)}</div></div>
   </div>
   <footer><button type="button" className="mb-filter-reset" onClick={()=>{setDraftStatus("all");setDraftOrder("sequence")}}>Reset</button><button type="button" className="mb-filter-done" data-mb-ripple="on" onClick={()=>{setStatus(draftStatus);setOrder(draftOrder);dialog.current?.close()}}>Apply filters</button></footer>
  </dialog>
 </section>;
}

function MockList({ctx}:{ctx:Context}){
 const router=useRouter(),lock=useRef(false);
 const [type,setType]=useState(()=>defaultMockPaper(ctx)),[filter,setFilter]=useState("all"),[examFilter,setExamFilter]=useState("all"),[stageFilter,setStageFilter]=useState("all"),[tests,setTests]=useState<DynamicMock[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState("");
 useEffect(()=>{let active=true;setLoading(true);setError("");setTests([]);void(async()=>{const db=createSupabaseBrowserClient();const {data,error}=await db.rpc("student_list_rule_full_length_tests");if(error)throw error;if(active){setTests(((Array.isArray(data)?data:[]) as DynamicMock[]).filter(t=>t.exam_id===ctx.examId));void recordFeature("mock_test",ctx.examId);}})().catch(()=>{if(active)setError("Mocks could not be loaded. Please refresh and try again.")}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[ctx.studentId,ctx.examId]);
 async function start(test:DynamicMock){if(lock.current)return;lock.current=true;setBusy(test.id);setError("");try{const {data,error}=await createSupabaseBrowserClient().rpc("student_start_rule_full_length_test",{p_test_id:test.id});if(error||!data?.test_id||!data?.attempt_id)throw Error(error?.message||"Unable to start test");router.push("/practice/session?"+new URLSearchParams({test:data.test_id,attempt:data.attempt_id,minutes:String(Math.ceil(Number(data.duration_seconds)/60))}));}catch(e:any){setError(e?.message||"Could not start this mock. Please try again.");lock.current=false;setBusy("");}}
 const exams=[...new Map(tests.map(t=>[t.exam_id,t.exam_name])).entries()],stages=[...new Set(tests.filter(t=>examFilter==="all"||t.exam_id===examFilter).map(t=>t.stage_name))];
 const ugc=ctx.examCode==="UGC_NET";
 const filtered=tests.filter(t=>(!ugc||(type==="full"?!t.paper_scope_id:t.paper_scope_id===type))&&(examFilter==="all"||t.exam_id===examFilter)&&(stageFilter==="all"||t.stage_name===stageFilter)&&(filter==="all"||(filter==="attempted"?t.attempts>0:!t.attempts))).sort(compareMockSequence);
 return <>
 <MobileMockCatalogue key={ctx.examId+"|"+ctx.studentId} ctx={ctx} tests={tests} loading={loading} busy={busy} error={error} onStart={start}/>
 <div className={s.desktopMockCatalogue}>
 <div className={s.tabs} role="group" aria-label="Mock type">{[...ctx.papers.map(p=>({id:p.id,name:p.label})),{id:"full",name:ugc?"Combined":"Full-length"}].map(t=><button key={t.id} type="button" disabled={!!busy} aria-pressed={type===t.id} onClick={()=>{setType(t.id);setFilter("all");setStageFilter("all")}}>{t.name}</button>)}</div>
 <section className={s.mockHero}><h2>{type==="full"?(ugc?"Combined Mock Tests":"Full-Length Mock Tests"):(ctx.papers.find(p=>p.id===type)?.label||"Paper")+(ugc?" Mock Tests":" Practice")}</h2>{type==="full"||ugc?<p>Actual question count, marking and duration are shown on each published mock.</p>:<small>{ctx.examName} · Paper-wise practice</small>}</section>
 {error&&<div className={s.error} role="alert">{error}</div>}
 {type!=="full"&&!ugc?<div className={s.empty}>Use <Link href={"/practice/build-test?paper="+encodeURIComponent(type)} className={s.secondary}>Build Your Test <ArrowRight size={16}/></Link> to practise this paper.</div>:loading?<div className={s.empty} role="status">Loading published mocks…</div>:<>
 <div className={s.filter}><label htmlFor="mock-exam">Exam</label><select id="mock-exam" disabled={!!busy} value={examFilter} onChange={e=>{setExamFilter(e.target.value);setStageFilter("all")}}><option value="all">{ctx.examName}</option>{exams.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></div>
 {stages.length>1&&<div className={s.filter}><label htmlFor="mock-stage">Stage</label><select id="mock-stage" disabled={!!busy} value={stageFilter} onChange={e=>setStageFilter(e.target.value)}><option value="all">All stages</option>{stages.map(st=> <option key={st} value={st}>{st}</option>)}</select></div>}
 <div className={s.filter}><label htmlFor="mock-status">Published mocks</label><select id="mock-status" disabled={!!busy} value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All mocks</option><option value="attempted">Attempted</option><option value="unattempted">Not attempted</option></select></div>
 <div className={s.list}>{filtered.length?filtered.map(t=>{const limited=t.max_attempts!=null&&t.attempts>=t.max_attempts&&!t.has_active_attempt;return <article key={t.id} className={s.row}><span className={s.rowIcon}><ClipboardList size={22}/></span><div className={s.rowCopy}><h3>{t.title}</h3><p>{[t.exam_name,t.stage_name,t.subject_name].filter(Boolean).join(" · ")}</p><p>{t.question_count} Qs · {Math.ceil(t.duration_seconds/60)} min · {t.total_marks} marks</p><p>{t.max_attempts==null?"Unlimited attempts":t.attempts+"/"+t.max_attempts+" attempts used"} · {t.show_solutions?"Solutions available":"Solutions hidden"}</p>{t.previous_score!=null&&<p className={s.score}>Previous score: {t.previous_score}/{t.previous_max_score??"—"}</p>}</div><button type="button" className={t.attempts?s.secondary:s.primary} disabled={!!busy||limited} onClick={()=>void start(t)}>{busy===t.id?"Preparing…":limited?"Limit reached":t.has_active_attempt?"Continue":t.attempts?"Reattempt":"Start test"}</button></article>}):!error&&<div className={s.empty}>{tests.length?"No mocks match this filter.":<>No published full-length mocks are available for your exam profile. Check your <Link href="/profile">profile</Link>.</>}</div>}</div>
 </>}
 </div>
 </>;
}

type FixedPyq={id:string;title:string;year:number;session:string|null;shift:string|null;paper_id:string;subject_id:string|null;subject_name:string|null;duration_seconds:number;total_marks:number;question_count:number};
function FixedPyqPapers({ctx,paper,subjectId}:{ctx:Context;paper:Paper;subjectId:string}){
 const router=useRouter(),lock=useRef(false);const [items,setItems]=useState<FixedPyq[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState("");
 const [query,setQuery]=useState(""),[year,setYear]=useState(""),[cycle,setCycle]=useState("");
 const years=Array.from(new Set(items.map(t=>t.year).filter(y=>Number.isFinite(y)))).sort((a,b)=>b-a),cycles=Array.from(new Set(items.map(t=>t.session).filter((v):v is string=>!!v))).sort();
 const visible=items.filter(t=>(!year||String(t.year)===year)&&(!cycle||t.session===cycle)&&[t.title,t.year,t.session,t.shift,t.subject_name].filter(Boolean).join(" ").toLowerCase().includes(query.trim().toLowerCase()));
 const reset=()=>{setQuery("");setYear("");setCycle("")};
 const controls=<><label>Year<select aria-label="Filter PYQ year" value={year} onChange={e=>setYear(e.target.value)} disabled={!!busy}><option value="">All years</option>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label><label>Session<select aria-label="Filter PYQ session" value={cycle} onChange={e=>setCycle(e.target.value)} disabled={!!busy}><option value="">All sessions</option>{cycles.map(v=><option key={v} value={v}>{v}</option>)}</select></label></>;
 useFilterMotion("[data-mb-pyq-list]",JSON.stringify([query,year,cycle]),!loading&&!error);
 useEffect(()=>{let active=true;setItems([]);setLoading(true);setError("");void(async()=>{if(!paper.stage_id)throw Error("Stage unavailable");const {data,error}=await createSupabaseBrowserClient().rpc("student_list_original_pyqs",{p_exam_id:ctx.examId,p_stage_id:paper.stage_id});if(error)throw error;if(active){setItems(((Array.isArray(data)?data:[]) as FixedPyq[]).filter(t=>t.paper_id===paper.id&&(!subjectId||!t.subject_id||t.subject_id===subjectId)));void recordFeature("pyq",ctx.examId,paper.id,subjectId||null);}})().catch(()=>{if(active)setError("Published papers could not be loaded.")}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[ctx.examId,paper.id,paper.stage_id,subjectId]);
 async function start(t:FixedPyq){if(lock.current)return;lock.current=true;setBusy(t.id);setError("");try{const {data,error}=await createSupabaseBrowserClient().rpc("student_start_fixed_pyq",{p_test_id:t.id});if(error||!data?.attempt_id||!data?.test_id)throw Error(error?.message||"Paper unavailable");router.push("/practice/session?"+new URLSearchParams({test:data.test_id,attempt:data.attempt_id,minutes:String(Math.ceil(Number(data.duration_seconds)/60))}));}catch(e:any){setError(e?.message||"Could not start this paper.");lock.current=false;setBusy("")}}
 return <section><div className={s.sectionHeading}><h2>Original exam papers</h2></div><p className={s.note}>Attempt the fixed paper in its original uploaded question order.</p>{error&&<div className={s.error} role="alert">{error}</div>}{!loading&&items.length>0&&<><div className="mb-filter-pyq-toolbar"><SearchField value={query} onChange={setQuery} label="Search original papers" placeholder="Search year, session, paper…" disabled={!!busy}/><div className="mb-filter-pyq-fields mb-filter-desktop">{controls}{(query||year||cycle)&&<button type="button" className={s.primary} disabled={!!busy} onClick={reset}>Reset</button>}</div><MobileGlassFilters count={Number(!!year)+Number(!!cycle)} onReset={reset} disabled={!!busy} summary={visible.length+" matching papers"}>{controls}</MobileGlassFilters></div><p className="mb-filter-count" aria-live="polite">{visible.length} original papers</p></>}{loading?<p className={s.note}>Loading published papers…</p>:visible.length?<div className={s.list} data-mb-pyq-list>{visible.map(t=><article className={s.row} key={t.id}><span className={s.rowIcon} data-tone="pyq"><CalendarDays size={22}/></span><div className={s.rowCopy}><h3><MatchText text={t.title} query={query}/></h3><p>{[t.year,t.session,t.shift,t.subject_name].filter(Boolean).join(" · ")} · {t.question_count} Qs · {Math.ceil(t.duration_seconds/60)} min · {t.total_marks} marks</p></div><button className={s.primary} disabled={!!busy} onClick={()=>void start(t)}>{busy===t.id?"Starting…":"Attempt paper"}</button></article>)}</div>:!error&&<div className={s.empty}>{items.length?"No papers match your filters.":"No original papers published for this selection yet."}{items.length>0&&<button type="button" className={s.primary} onClick={reset}>Reset filters</button>}</div>}</section>
}
function PyqList({ctx}:{ctx:Context}){
 const [paperId,setPaperId]=useState(ctx.preferred?.paper_id||ctx.papers[0]?.id||""),[subjectId,setSubjectId]=useState("");
 const paper=ctx.papers.find(p=>p.id===paperId);
 const selected=paper?.subjects.find(s=>s.id===subjectId)?.id||"";
 return <><div className={s.subjectBanner}><span>{ctx.examName}</span><BookOpen size={21}/></div><div className={s.tabs} role="group" aria-label="Paper">{ctx.papers.map(p=><button type="button" key={p.id} aria-pressed={paperId===p.id} onClick={()=>{setPaperId(p.id);setSubjectId("")}}>{p.label}</button>)}</div>{paper&&paper.subjects.length>1&&<div className={s.filter}><label>Subject<select value={selected} onChange={e=>setSubjectId(e.target.value)}><option value="">All eligible subjects</option>{paper.subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label></div>}{paper?<FixedPyqPapers key={paper.id+"|"+selected} ctx={ctx} paper={paper} subjectId={selected}/>:<div className={s.empty}>No eligible papers available.</div>}<div className={s.filter} style={{marginTop:14}}><span className={s.note}>For filtered or unit-wise PYQ practice, use Build Your Test.</span><Link className={s.primary} href={"/practice/build-test?"+new URLSearchParams({paper:paperId,source:"pyq",...(selected?{subject:selected}:{})}).toString()}>Build PYQ practice <ArrowRight size={16}/></Link></div></>
}
export default function PracticeCentre(){
 const router=useRouter();
 const [ctx,setCtx]=useState<Context|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[view,setView]=useState<"home"|"mocks"|"pyq"|"history">("home");
 useEffect(()=>{const change=()=>{const hash=window.location.hash;setView(hash==="#full-length-mocks"?"mocks":hash==="#pyqs"?"pyq":hash==="#test-history"?"history":"home")};change();window.addEventListener("hashchange",change);return()=>window.removeEventListener("hashchange",change)},[]);
 useEffect(()=>{let active=true;void(async()=>{const db=createSupabaseBrowserClient();const {data:{user},error:authError}=await verifiedStudentForRead(db);if(authError||!user){router.replace("/login");return}if(user.user_metadata?.onboarding_completed!==true){router.replace("/onboarding");return}const exam=await readNavigationPracticeContext(db,user.id);const paperRows=exam.papers.map(p=>({...p,label:paperLabel(exam,p)})),subjectRows=paperRows.flatMap(p=>p.subjects.map(s=>({...s,paper_id:p.id})));const preferred=subjectRows.find(x=>x.id===exam.selected_subject_id)||null;if(active)setCtx({examId:exam.id,examCode:exam.code,examName:exam.name,studentId:user.id,papers:paperRows,subjects:subjectRows,preferred,stages:exam.stages});})().catch(()=>{if(active)setError("Practice Centre could not load your exam information. Refresh to try again.")}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[router]);
 function back(){window.history.pushState(null,"",window.location.pathname+window.location.search);setView("home");window.scrollTo(0,0)}
 const mobileHome=view==="home"&&!!ctx&&!loading;
 const mobileMocks=view==="mocks"&&!!ctx&&!loading;
 const openHistory=()=>{window.history.pushState(null,"",window.location.pathname+window.location.search+"#test-history");setView("history");window.scrollTo(0,0)};
 const navigatePractice=(next:"mocks"|"pyq")=>{setView(next);window.scrollTo(0,0)};
 return <PracticeShell><main className={`${s.main} ${mobileHome?s.mobilePracticeMain:mobileMocks?s.mobileMockMain:view==="history"?s.historyViewMain:""}`}>
  {view!=="home"&&<button type="button" className={s.back} style={{border:0,background:"transparent",cursor:"pointer",padding:0}} onClick={back}><ArrowLeft size={17}/>Practice Centre</button>}
  <div className={`${s.heading} ${mobileHome?s.homeHeading:""}`}><h1>{view==="home"?"Practice Centre":view==="mocks"?"Mock Tests":view==="history"?"Test History":"Previous Year Questions"}</h1><span className={s.exam}><GraduationCap size={18}/>{ctx?.examName||"Primary exam"}{ctx?.preferred?" · "+ctx.preferred.name:""}</span></div>
  {error&&<div className={s.error} role="alert">{error} <button type="button" className={s.secondary} onClick={()=>window.location.reload()}>Retry</button></div>}
  {loading?<MockMasterLoading variant="builder" title="Preparing your practice centre…"/>:ctx&&(view==="home"?<>
   <div className={s.desktopPractice}><PreparationBanner/>
   <div className={`${s.sectionHeading} ${s.chooseHeading}`}><h2>Choose your practice</h2></div>
   <div className={s.cards}>{features.map(({tone,title,description,detail,action,href,Icon})=>{const content=<><span className={s.featureIcon} data-mb-card-icon><Icon size={25} aria-hidden="true"/></span><div className={s.copy}><h2>{title}</h2><p>{description}</p><span className={s.mobileDetail}>{tone==="pyq"?"Original papers":detail}</span></div><span className={s.features}>{detail}</span><span className={s.action}>{action}<ArrowRight size={17} aria-hidden="true" data-mb-card-arrow/></span><ChevronRight className={s.mobileChevron} data-mb-card-arrow size={18} aria-hidden="true"/></>;return tone==="build"?<Link key={tone} className={s.feature} data-mb-card data-mb-ripple="on" data-tone={tone} href={href}>{content}</Link>:<a key={tone} className={s.feature} data-mb-card data-mb-ripple="on" data-tone={tone} href={href} onClick={()=>{setView(tone==="mocks"?"mocks":"pyq");window.scrollTo(0,0)}}>{content}</a>})}</div>
   </div><PracticeHistory ctx={ctx} onNavigate={navigatePractice} onHistory={openHistory}/>
  </>:view==="history"?<HistoryView ctx={ctx}/>:view==="mocks"?<MockList ctx={ctx}/>:<PyqList ctx={ctx}/>)}
  <footer className={`${s.footer} ${mobileHome?s.desktopFooter:""}`}>Mock Buddy · Practice. Improve. Achieve.</footer>{mobileHome&&<footer className={s.mobileFooter}>A Buddy for Every Attempt.</footer>}
 </main></PracticeShell>;
}
