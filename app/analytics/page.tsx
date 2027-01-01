"use client";

import {useEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {useRouter} from "next/navigation";
import Link from "next/link";
import {Activity,BarChart3,BookOpenCheck,CalendarDays,ChevronDown,ChevronLeft,ChevronRight,Clock3,GraduationCap,LayoutDashboard,Play,RefreshCw,Sparkles,Target,Grid2X2,LockKeyhole,CheckCircle2} from "lucide-react";
import StudentWorkspaceHeader from "@/components/navigation/StudentWorkspaceHeader";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import {verifiedStudentForRead,navigationRead,getNavigationRead} from "@/lib/student/navigation-cache";
import {readExamWorkspace,primaryExam} from "@/lib/student/exam-workspace";
import "./analytics.css";
import {useExpandMotion} from "@/components/ui/useExpandMotion";
import {useChartMotion} from "@/components/ui/useChartMotion";
import {useFilterMotion} from "@/components/ui/FilterInteractions";
import AchievementCelebration,{activeStudyStreak} from "@/components/ui/AchievementCelebration";

type Range="today"|"week"|"month"|"quarter"|"all"|"custom";
type Tab="overview"|"performance"|"syllabus";
type Stats={answered?:number;unique_questions?:number;tests?:number;accuracy?:number|null;avg_seconds?:number|null;timed?:number};
type Unit={id:string;name:string;unit_number:number|null;paper_code:string;total:number;covered:number;answered:number;unique_questions:number;incorrect:number;accuracy:number|null;avg_seconds:number|null};
type Topic=Omit<Unit,"paper_code"|"unit_number"|"avg_seconds">&{unit_id:string};
type Paper={paper_code:string;official_paper_code?:string;paper_id?:string;subject_id?:string;paper_name:string;subject_name:string;total:number;attempted:number};
type Day={activity_day:string;questions:number;tests:number;accuracy:number|null};
type Mock={id:string;title:string;at_time:string;activity_date:string;score:number;max_score:number;legacy_stack:boolean;paper1:number;paper2:number};
type Difficulty={paper_code:string;difficulty:string;answered:number;incorrect:number;accuracy:number|null};
type Timing={paper_code:string;timed:number;total:number;fast_correct:number;slow_correct:number;fast_incorrect:number;slow_incorrect:number};
type Data={current:Stats;previous:Stats|null;bank:{total:number;attempted:number};papers:Paper[];units:Unit[];topics:Topic[];difficulty:Difficulty[];timing:Timing[];activity:Day[];mocks:Mock[];mock_max:number|null;mock_best:number|null;mock_avg:number|null;previous_mock_avg:number|null;from:string|null;to:string;today:string};

const fmt=(n:number|undefined|null)=>n==null?"—":Number(n).toLocaleString("en-IN",{maximumFractionDigits:1});
const pct=(n:number|undefined|null)=>n==null?"—":fmt(n)+"%";
const cov=(a:number,b:number)=>b>0?100*a/b:null;
const coveragePct=(n:number|null)=>n==null?"—":Math.round(n)+"%";
const cap=(v:number|null|undefined)=>Math.max(0,Math.min(100,Number(v)||0));
const date=(d:Date)=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).filter(x=>x.type!=="literal").reduce((o,x)=>({...o,[x.type]:x.value}),{} as Record<string,string>);
const todayKey=()=>{const d=date(new Date());return d.year+"-"+d.month+"-"+d.day};
const shift=(s:string,n:number)=>{const d=new Date(s+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const daysBetween=(a:string,b:string)=>Math.round((Date.parse(b)-Date.parse(a))/86400000)+1;
const prettyDate=(d:string)=>new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",timeZone:"UTC"}).format(new Date(d+"T00:00:00Z"));
const timeLabel=(n:number|null|undefined)=>n==null?"—":Math.round(n)+"s";
const accuracyTone=(a:number|null)=>a==null?"idle":a>=80?"good":a>=60?"warn":"bad";
const coverageTone=(p:number|null)=>p==null||p===0?"idle":p>=75?"good":p>=40?"primary":"warn";
const sampleTone=(u:{unique_questions:number;accuracy:number|null})=>u.unique_questions<20?"idle":accuracyTone(u.accuracy);
const sampleLabel=(u:{unique_questions:number;accuracy:number|null})=>u.unique_questions===0?"No graded answers":u.unique_questions<20?"Insufficient data":u.accuracy==null?"No graded answers":u.accuracy>=80?"Strong":u.accuracy>=60?"Developing":"Needs improvement";
const bucket=(u:Unit)=>u.total===0||u.unique_questions<20||u.accuracy==null?"insufficient":u.accuracy>=80?(cap(cov(u.covered,u.total))>=50?"strong":"expand"):(cap(cov(u.covered,u.total))>=50?"revise":"foundation");
const change=(a:number|null|undefined,b:number|null|undefined)=>a==null||b==null?null:Number((a-b).toFixed(1));
const delta=(n:number|null,suffix="")=>n==null?"—":(n>0?"+":"")+fmt(n)+suffix;
function Bar({value,tone="primary"}:{value:number|null; tone?:string}){return <div className="mban-bar" role="progressbar" aria-label="Percentage" aria-valuenow={value==null?undefined:cap(value)}><span data-tone={tone} style={{width:cap(value)+"%"}}/></div>}
function Empty({children}:{children:ReactNode}){return <p className="mban-empty">{children}</p>}
function Metric({label,value,sub,tone,kind,progress,mobileLabel,mobileSub}:{label:string;value:string;sub:string;tone?:string;kind:"accuracy"|"coverage"|"activity"|"mock";progress:number|null;mobileLabel?:string;mobileSub?:string}){
 const Icon={accuracy:Target,coverage:BookOpenCheck,activity:CalendarDays,mock:GraduationCap}[kind];
 const hasProgress=progress!=null&&Number.isFinite(progress);
 return <article className="mban-card mban-metric" data-metric={kind}><small><span className="mban-metric-desktop-label">{label}</span><span className="mban-metric-mobile-label">{mobileLabel||label}</span></small><strong>{value}</strong><span className="mban-metric-icon" aria-hidden="true"><Icon size={17} strokeWidth={1.9}/></span><small data-text-tone={tone||"muted"}><span className="mban-metric-desktop-sub">{sub}</span><span className="mban-metric-mobile-sub">{mobileSub||sub}</span></small><span className="mban-metric-track" aria-hidden="true">{hasProgress&&<i style={{width:cap(progress)+"%"}}/>}</span></article>
}
function Panel({id,title,summary,icon,open,toggle,children,wide=false}:{id:string;title:string;summary:string;icon:ReactNode;open:string;toggle:(id:string)=>void;children:ReactNode;wide?:boolean}){
 return <section className={"mban-card mban-panel"+(wide?" mban-wide":"")} data-open={open===id} id={"mban-"+id}>
 <h2 className="mban-desktop-title">{title}</h2><button type="button" className="mban-panel-toggle" aria-expanded={open===id} aria-controls={"mban-body-"+id} onClick={()=>toggle(id)}><span className="mban-icon">{icon}</span><span><strong>{title}</strong><small>{summary}</small></span><ChevronDown size={18} className="mban-chevron"/></button>
 <div className="mban-panel-body" data-m8-group={id} id={"mban-body-"+id}>{children}</div></section>
}
function Calendar({data}:{data:Data}){
 const [month,setMonth]=useState(data.to.slice(0,7)),[chosen,setChosen]=useState("");
 const map=useMemo(()=>new Map(data.activity.map(d=>[d.activity_day,d])),[data.activity]);
 const from=data.from||data.activity[0]?.activity_day||data.to;
 const selectedDays=data.activity.filter(x=>x.activity_day>=from&&x.activity_day<=data.to&&x.questions>0);
 let longest=0,run=0,prev="";
 for(const d of selectedDays){run=prev&&shift(prev,1)===d.activity_day?run+1:1;longest=Math.max(longest,run);prev=d.activity_day}
 let current=0,day=data.to;if(day===data.today&&!map.has(day))day=shift(day,-1);
 while(day>=from&&map.has(day)){current++;day=shift(day,-1)}
 const first=month+"-01",offset=(new Date(first+"T00:00:00Z").getUTCDay()+6)%7;
 const nextMonth=(m:string,step:number)=>{const d=new Date(m+"-01T00:00:00Z");d.setUTCMonth(d.getUTCMonth()+step);return d.toISOString().slice(0,7)};
 const monthEnd=shift(nextMonth(month,1)+"-01",-1),count=Number(monthEnd.slice(-2));
 const dayInfo=chosen&&chosen>=from&&chosen<=data.to?map.get(chosen):undefined;
 return <><div className="mban-mini-metrics"><div><strong>{current} days</strong><small>Streak at period end</small></div><div><strong>{longest} days</strong><small>Longest in period</small></div><div><strong>{selectedDays.length}/{Math.max(1,daysBetween(from,data.to))}</strong><small>Active days</small></div></div>
 <div className="mban-calendar-head"><button type="button" className="mban-icon-btn" aria-label="Previous month" disabled={month<=from.slice(0,7)} onClick={()=>{setMonth(nextMonth(month,-1));setChosen("")}}><ChevronLeft size={17}/></button><strong>{new Intl.DateTimeFormat("en-IN",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(first+"T00:00:00Z"))}</strong><button type="button" className="mban-icon-btn" aria-label="Next month" disabled={month>=data.to.slice(0,7)} onClick={()=>{setMonth(nextMonth(month,1));setChosen("")}}><ChevronRight size={17}/></button></div>
 <div className="mban-calendar">{["M","T","W","T","F","S","S"].map((x,i)=><small key={"w"+i}>{x}</small>)}{Array.from({length:offset},(_,i)=><span key={"blank"+i}/>)}{Array.from({length:count},(_,i)=>{const key=shift(first,i),n=map.get(key)?.questions||0,out=key<from||key>data.to;const level=out?0:n===0?0:n<10?1:n<25?2:n<50?3:4;return <button type="button" key={key} data-level={level} disabled={out} aria-pressed={chosen===key} title={prettyDate(key)+": "+n+" unique questions"} aria-label={prettyDate(key)+", "+n+" unique questions"} onClick={()=>setChosen(key)}>{i+1}</button>})}</div>
 <div className="mban-calendar-detail">{chosen?<><strong>{prettyDate(chosen)}</strong><small>{dayInfo?fmt(dayInfo.questions)+" unique questions · "+fmt(dayInfo.tests)+" tests · "+pct(dayInfo.accuracy)+" accuracy":"No graded activity"}</small></>:<small>Tap a date to see activity · darker = more unique questions</small>}</div></>
}
export default function AnalyticsPage(){
 const router=useRouter();
 const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 const [tab,setTab]=useState<Tab>("overview"),[range,setRange]=useState<Range>("month"),[from,setFrom]=useState(""),[to,setTo]=useState(""),[open,setOpen]=useState(""),[paper,setPaper]=useState("PAPER_1"),[sort,setSort]=useState("priority"),[coverageFilter,setCoverageFilter]=useState<"all"|"not-started"|"in-progress"|"completed">("all"),[coverageSort,setCoverageSort]=useState<"syllabus"|"weakest">("syllabus"),[busy,setBusy]=useState(false);
 const request=useRef(0),lock=useRef(false);
 const [achievementScope,setAchievementScope]=useState("");
 const [chartUnit,setChartUnit]=useState(""),[chartDifficulty,setChartDifficulty]=useState(""),[chartMock,setChartMock]=useState("");
 useChartMotion(".mban-shell","analytics",!loading);
 const today=todayKey();
 const bounds=useMemo(()=>({from:range==="today"?today:range==="week"?shift(today,-6):range==="month"?shift(today,-29):range==="quarter"?shift(today,-89):range==="custom"?from||null:null,to:range==="custom"?to||today:today}),[range,from,to,today]);
 const invalid=range==="custom"&&(!from||!to||from>to||to>today);
 useEffect(()=>{
  if(invalid){setRefreshing(false);setLoading(false);return}
  const seq=++request.current;let active=true;setRefreshing(true);setError("");
  void(async()=>{try{
   const db=createSupabaseBrowserClient();const {data:auth,error:authError}=await verifiedStudentForRead(db);
   if(authError)throw new Error("Could not verify your session.");if(!auth.user){router.replace("/login");return}
   const workspace=await navigationRead(db,auth.user.id,"exam-workspace",()=>readExamWorkspace(db),15000);
   const exam=primaryExam(workspace);if(!exam)throw Error("Primary exam unavailable.");
   const key="analytics:"+exam.id+":"+(exam.selected_subject_id||"")+":"+(bounds.from||"all")+":"+bounds.to;
   const cached=getNavigationRead<Data>(db,auth.user.id,key);
   if(cached&&active&&seq===request.current){setData(cached);setLoading(false)}
   const payload=await navigationRead<Data>(db,auth.user.id,key,async()=>{
    const {data,error}=await db.rpc("student_get_preparation_analytics",{p_from:bounds.from,p_to:bounds.to});
    if(error||!data)throw new Error(error?.message||"Analytics unavailable");
    return data as Data;
   },20000,true);
   if(active&&seq===request.current){setData(payload);setAchievementScope(auth.user.id+":"+exam.id)}
  }catch(e){if(active&&seq===request.current){setData(null);setError(e instanceof Error?e.message:"Analytics unavailable")}}finally{if(active&&seq===request.current){setLoading(false);setRefreshing(false)}}})();
  return()=>{active=false};
 },[bounds.from,bounds.to,invalid,retry,router]);
 const chooseTab=(t:Tab)=>{setTab(t);setOpen("");setCoverageFilter("all")};
 const choosePaper=(v:string)=>{setPaper(v);setOpen("");setCoverageFilter("all");setChartUnit("");setChartDifficulty("")};
 const captureExpand=useExpandMotion(".mban-panel,.mban-locked-unit",open);
 const toggle=(id:string)=>{captureExpand();const next=open===id?"":id;setOpen(next);if(next&&window.matchMedia("(max-width:760px)").matches)requestAnimationFrame(()=>document.getElementById("mban-"+next)?.scrollIntoView({block:"start",behavior:"smooth"}))};
 const drill=async(code:string,unit?:string,difficulty?:string,unattempted=false)=>{
  if(lock.current)return;lock.current=true;setBusy(true);setError("");
  try{const {data:r,error:e}=await createSupabaseBrowserClient().rpc("student_start_preparation_drill",{p_paper_code:code,p_unit_id:unit||null,p_difficulty:difficulty||null,p_unattempted:unattempted});if(e||!r?.attempt_id)throw new Error(e?.message||"No eligible questions");router.push("/practice/session?"+new URLSearchParams({test:r.test_id,attempt:r.attempt_id,minutes:String(Math.ceil(r.duration_seconds/60))}))}catch(e){setError(e instanceof Error?e.message:"Practice unavailable")}finally{lock.current=false;setBusy(false)}
 };
 const papers=data?.papers||[],selectedPaper=papers.find(p=>p.paper_code===paper)||papers[0],code=selectedPaper?.paper_code||"";
 const units=(data?.units||[]).filter(u=>u.paper_code===code);
 const coverageUnits=units.map((u,i)=>({...u,displayNumber:u.unit_number??i+1,status:u.total<=0?"unavailable":u.covered>=u.total?"completed":u.covered>0?"in-progress":"not-started"}));
 const completedCoverage=coverageUnits.filter(u=>u.status==="completed").length;
 const availableCoverage=coverageUnits.filter(u=>u.total>0).length;
 const filteredCoverage=coverageUnits.filter(u=>coverageFilter==="all"||u.status===coverageFilter);
 const visibleCoverage=coverageSort==="weakest"?[...filteredCoverage].sort((a,b)=>(a.total>0?cap(cov(a.covered,a.total)):101)-(b.total>0?cap(cov(b.covered,b.total)):101)||a.displayNumber-b.displayNumber):filteredCoverage;
 const unitOrder=sort==="syllabus"?units:[...units].sort((a,b)=>sort==="accuracy"?(a.accuracy??101)-(b.accuracy??101):Number(b.unique_questions>=20&&b.accuracy!=null&&b.accuracy<60)-Number(a.unique_questions>=20&&a.accuracy!=null&&a.accuracy<60)||(b.incorrect-a.incorrect)||(a.accuracy??101)-(b.accuracy??101));
 const actualDifficulty=(data?.difficulty||[]).filter(d=>d.paper_code===code);
 const difficulty=(["easy","moderate","hard"] as const).map(level=>actualDifficulty.find(d=>d.difficulty===level)||{paper_code:code,difficulty:level,answered:0,incorrect:0,accuracy:null});
 const unclassified=actualDifficulty.filter(d=>!["easy","moderate","hard"].includes(d.difficulty)).reduce((sum,d)=>sum+Number(d.answered||0),0);
 const timing=data?.timing.find(t=>t.paper_code===code);
 const current=data?.current||{},previous=data?.previous,bank=data?.bank,bankPct=bank?cov(bank.attempted,bank.total):null;
 const mocks=data?.mocks||[],latest=mocks[mocks.length-1],lastFive=mocks.slice(-5),mockRecent=lastFive.length?lastFive.reduce((n,m)=>n+Number(m.score),0)/lastFive.length:null;
 const highlightedMock=mocks.find(m=>m.id===chartMock);
 const mockMax=Number(data?.mock_max||latest?.max_score)||null,legacyStack=mocks.length>0&&mocks.every(m=>m.legacy_stack&&m.paper1>=0&&m.paper2>=0&&Math.abs(m.paper1+m.paper2-m.score)<.05);
 const paperLabel=(p:Paper)=>p.paper_code==="PAPER_1"?"Paper 1":p.paper_code==="PAPER_2"?"Paper 2 · "+p.subject_name:p.paper_name+" · "+p.subject_name;
 const accDelta=change(current.accuracy,previous?.accuracy),speedDelta=change(current.avg_seconds,previous?.avg_seconds);
 const speedComparable=Boolean(current.timed&&previous?.timed&&current.timed===current.answered&&previous.timed===previous.answered);
 const activityFrom=data?.from||data?.activity[0]?.activity_day||data?.to||today,active=(data?.activity||[]).filter(d=>d.activity_day>=activityFrom&&d.activity_day<=(data?.to||today)&&d.questions>0).length;
 const allUnits=data?.units||[];
 const weak=allUnits.filter(u=>u.unique_questions>=20&&u.accuracy!=null&&u.accuracy<60&&u.incorrect>0&&u.total>0).sort((a,b)=>b.incorrect-a.incorrect||(a.accuracy??100)-(b.accuracy??100))[0];
 const expand=allUnits.filter(u=>u.id!==weak?.id&&u.total>0&&u.covered<u.total&&cap(cov(u.covered,u.total))<50).sort((a,b)=>cap(cov(a.covered,a.total))-cap(cov(b.covered,b.total))||b.total-a.total)[0];
 useFilterMotion(".mban-syllabus-grid",JSON.stringify([code,coverageFilter,coverageSort]),tab==="syllabus"&&!loading&&!refreshing&&!invalid&&!error&&!!data);
 const panelProps={open,toggle};
 if(loading)return <MockMasterLoading variant="workspace" mascot="thinking-buddy" title="Finding your insights" message="Good practice deserves a closer look."/>;
 return <main className="an-page mban-shell" data-analytics-tab={tab}><StudentWorkspaceHeader/><div className="mban-wrap" aria-busy={refreshing}>
 <header className="mban-heading"><h1>Analytics</h1><div className="mban-heading-actions">{tab!=="syllabus"?<select aria-label="Date range" value={range} onChange={e=>setRange(e.target.value as Range)}>{[["today","Today"],["week","Last 7 days"],["month","Last 30 days"],["quarter","Last 90 days"],["all","All time"],["custom","Custom range"]].map(([v,n])=><option key={v} value={v}>{n}</option>)}</select>:<small>All-time coverage</small>}<button type="button" className="mban-icon-btn" disabled={refreshing} aria-label="Refresh analytics" onClick={()=>setRetry(n=>n+1)}><RefreshCw size={17} className={refreshing?"mban-spin":""}/></button></div></header>
 {!refreshing&&!error&&!invalid&&!busy&&achievementScope&&data?.today===today&&data?.to===today&&Array.isArray(data?.activity)&&<AchievementCelebration key={achievementScope} scope={achievementScope} streak={activeStudyStreak(data.activity.map(d=>({day:d.activity_day,questions:d.questions})),today)}/>}
 <nav className="mban-tabs" aria-label="Analytics sections">{([{id:"overview",label:"Overview",Icon:LayoutDashboard},{id:"performance",label:"Performance",Icon:Activity},{id:"syllabus",label:"Syllabus Progress",Icon:BookOpenCheck}] as const).map(({id,label,Icon})=><button key={id} type="button" aria-pressed={tab===id} onClick={()=>chooseTab(id)}><Icon size={15}/>{label}</button>)}</nav>
 {tab!=="syllabus"&&range==="custom"&&<div className="mban-custom"><label>From <input aria-label="From date" type="date" value={from} max={to||today} onChange={e=>setFrom(e.target.value)}/></label><label>To <input aria-label="To date" type="date" value={to} min={from||undefined} max={today} onChange={e=>setTo(e.target.value)}/></label></div>}
 {error&&<div className="mban-error" role="alert">{error} <button type="button" onClick={()=>setRetry(n=>n+1)}>Refresh</button></div>}
 {refreshing?<div className="mban-card"><Empty>Updating analytics…</Empty></div>:invalid&&tab!=="syllabus"?<div className="mban-card"><Empty>Select a valid start and end date.</Empty></div>:!data?<div className="mban-card"><Empty>Analytics could not be loaded. Use refresh to retry.</Empty></div>:<>
 {tab==="overview"&&<>
 <div className="mban-metrics" data-m8-group="overview-metrics">
 <Metric kind="accuracy" progress={current.accuracy??null} label="Overall accuracy" value={pct(current.accuracy)} sub={accDelta==null?"Graded answers":delta(accDelta," pp")+" vs previous"} tone={accDelta==null?"muted":accDelta>=0?"good":"bad"}/>
 <Metric kind="coverage" progress={bankPct} mobileSub={fmt(bank?.attempted)+"/"+fmt(bank?.total)+" · All time"} label="Question coverage" value={pct(bankPct)} sub={fmt(bank?.attempted)+" / "+fmt(bank?.total)+" · all time"}/>
 <Metric kind="activity" progress={100*active/Math.max(1,daysBetween(activityFrom,data.to))} mobileSub="Days with activity" label="Active days" value={active+"/"+Math.max(1,daysBetween(activityFrom,data.to))} sub="Days with graded activity"/>
 <Metric kind="mock" progress={mockRecent==null?null:cov(mockRecent,mockMax||0)} mobileLabel="Mock average" mobileSub={lastFive.length?"Latest "+lastFive.length+" comparable mocks":"No comparable mocks"} label="Full-length mock avg." value={mockRecent==null?"—":fmt(mockRecent)+"/"+fmt(mockMax)} sub={lastFive.length?"Latest "+lastFive.length+" comparable mocks":"No comparable mocks yet"}/>
 </div>
 <div className="mban-overview-grid">
 <Panel id="mocks" title="Full-length Mock Performance" summary={latest?"Latest "+fmt(latest.score)+"/"+fmt(mockMax):"No comparable mocks yet"} icon={<GraduationCap size={19}/>} {...panelProps}>
 {latest?<><div className="mban-mini-metrics"><div><small>Latest</small><strong>{fmt(latest.score)}/300</strong></div><div><small>Best in period</small><strong>{fmt(data.mock_best)}/300</strong></div><div><small>Last {lastFive.length} average</small><strong>{fmt(mockRecent)}/300</strong></div></div>
 <div className="mban-mock-chart" data-m8-selected={!!highlightedMock} aria-label={legacyStack?"Full-length mock scores by paper":"Comparable full-length mock scores"}><div className="mban-axis">{[mockMax||0,(mockMax||0)*2/3,(mockMax||0)/3,0].map((v,i)=><small key={i}>{fmt(v)}</small>)}</div><div className="mban-bars">{mocks.map((m,i)=><Link key={m.id} data-m8-active={highlightedMock?.id===m.id} onPointerEnter={e=>{if(e.pointerType==="mouse")setChartMock(m.id)}} onPointerLeave={e=>{if(e.pointerType==="mouse"&&document.activeElement!==e.currentTarget)setChartMock(old=>old===m.id?"":old)}} onFocus={()=>setChartMock(m.id)} onBlur={()=>setChartMock(old=>old===m.id?"":old)} href={"/practice/result?attempt="+encodeURIComponent(m.id)} title={m.title+" · "+prettyDate(m.activity_date)+" · "+(legacyStack?"Paper 1 "+m.paper1+"/100 · Paper 2 "+m.paper2+"/200":fmt(m.score)+"/"+fmt(m.max_score))} aria-label={m.title+", "+m.score+" out of "+m.max_score+", open result"}><div className="mban-bar-area"><div className="mban-stack" style={{height:cap(cov(m.score,m.max_score))+"%"}}><b>{fmt(m.score)}</b>{legacyStack?<><span style={{flex:Number(m.paper2)}}/><span style={{flex:Number(m.paper1)}}/></>:<span style={{flex:1}}/>}</div></div><small>{prettyDate(m.activity_date)}</small></Link>)}</div></div>
 <div className="mban-legend">{legacyStack?<><span><i className="p1"/>Paper 1</span><span><i className="p2"/>Paper 2</span></>:<span><i className="p1"/>Score</span>}<small>{highlightedMock?prettyDate(highlightedMock.activity_date)+" · "+fmt(highlightedMock.score)+"/"+fmt(highlightedMock.max_score):"Tap a bar for result"}</small></div></>:<Empty>Complete a full-length mock to see comparable first-attempt scores for the same exam pattern.</Empty>}
 </Panel>
 <Panel id="next" title="Your Next Steps" summary={weak||expand?[weak,expand].filter(Boolean).length+" priority areas":"No priority areas yet"} icon={<Sparkles size={18}/>} {...panelProps}>
 {weak&&<div className="mban-action" data-tone="bad"><strong>{weak.name}</strong><small>{pct(weak.accuracy)} accuracy · {fmt(weak.incorrect)} incorrect answers</small><Link href={"/personal-notebook?category=incorrect&unit="+encodeURIComponent(weak.name)+"&paper="+encodeURIComponent(papers.find(p=>p.paper_code===weak.paper_code)?.paper_name||"")}>Review mistakes <ChevronRight size={15}/></Link></div>}
 {expand&&<div className="mban-action" data-tone="warn"><strong>{expand.name}</strong><small>{pct(cov(expand.covered,expand.total))} question coverage · {fmt(expand.total-expand.covered)} remaining</small><button type="button" disabled={busy} onClick={()=>void drill(expand.paper_code,expand.id,undefined,true)}>Start Unit Drill <Play size={14}/></button></div>}
 {!weak&&!expand&&<Empty>No evidence-based priority areas for this period. Complete more tests to see recommendations.</Empty>}
 </Panel>
 <Panel id="activity" title="Study Activity" summary={active+" active days"} icon={<CalendarDays size={18}/>} {...panelProps}><Calendar key={data.to+"-"+data.from} data={data}/></Panel>
 <Panel id="compare" title="Performance Comparison" summary={accDelta==null?"Previous-period data needed":"Accuracy "+delta(accDelta," pp")} icon={<BarChart3 size={18}/>} {...panelProps}>
 {!previous?<Empty>Select a finite date range to compare an equal preceding calendar period.</Empty>:<><small className="mban-note">Current period vs preceding period of equal length</small>{[
 {n:"Accuracy",a:pct(previous.accuracy),b:pct(current.accuracy),d:delta(accDelta," pp"),tone:accDelta==null?"muted":accDelta>=0?"good":"bad"},
 {n:"Unique questions",a:fmt(previous.unique_questions??0),b:fmt(current.unique_questions??0),d:delta(change(current.unique_questions??0,previous.unique_questions??0)),tone:"muted"},
 {n:"Avg. solving time",a:timeLabel(previous.avg_seconds),b:timeLabel(current.avg_seconds),d:speedDelta==null?"—":delta(speedDelta,"s"),tone:speedComparable&&speedDelta!=null&&speedDelta<0&&accDelta!=null&&accDelta>=0?"good":"muted"},
 {n:"Mock average",a:fmt(data.previous_mock_avg),b:fmt(data.mock_avg),d:delta(change(data.mock_avg,data.previous_mock_avg)," marks"),tone:data.mock_avg!=null&&data.previous_mock_avg!=null&&data.mock_avg>=data.previous_mock_avg?"good":"muted"}
 ].map(r=><div className="mban-compare" key={r.n}><span>{r.n}</span><strong>{r.a} → {r.b}</strong><small data-text-tone={r.tone}>{r.d}</small></div>)}</>}
 </Panel>
 </div></>}
 {tab==="performance"&&<>
 <div className="mban-paper-head"><div className="mban-paper-tabs">{papers.map(p=><button type="button" key={p.paper_code} aria-pressed={code===p.paper_code} onClick={()=>choosePaper(p.paper_code)}>{paperLabel(p)}</button>)}</div><select aria-label="Sort units" value={sort} onChange={e=>setSort(e.target.value)}><option value="priority">Sort: Priority</option><option value="syllabus">Sort: Syllabus order</option><option value="accuracy">Sort: Accuracy</option></select></div>
 <div className="mban-performance-grid">
 <Panel id="matrix" title="Preparation Matrix" summary="Accuracy vs question coverage" icon={<Grid2X2 size={18}/>} {...panelProps}>
 <div className="mban-matrix-axis">Accuracy ↑</div><div className="mban-matrix">{([{id:"expand",n:"Expand Practice",tone:"blue"},{id:"strong",n:"Strong Areas",tone:"good"},{id:"foundation",n:"Build Foundation",tone:"warn"},{id:"revise",n:"Priority Revision",tone:"bad"}] as const).map(g=><div className="mban-quadrant" data-tone={g.tone} key={g.id}><strong>{g.n}</strong>{units.filter(u=>bucket(u)===g.id).length?units.filter(u=>bucket(u)===g.id).map(u=><button type="button" key={u.id} title={pct(u.accuracy)+" accuracy · "+pct(cov(u.covered,u.total))+" coverage"} onClick={()=>{if(window.matchMedia("(max-width:760px)").matches)toggle("units");else document.getElementById("mban-unit-"+u.id)?.scrollIntoView({block:"center",behavior:"smooth"})}}>{u.name}</button>):<small>None yet</small>}</div>)}</div><div className="mban-matrix-axis mban-matrix-x">Question coverage →</div>
 </Panel>
 <Panel id="units" title="Unit-wise Performance" summary={units.length+" units · selected period"} icon={<Target size={18}/>} {...panelProps}>
 {unitOrder.length?<div key={code+"-"+sort} className="mban-unit-list" tabIndex={0} role="region" aria-label="Scrollable unit-wise performance list">{unitOrder.map(u=><div className="mban-unit-row" data-m8-active={chartUnit===u.id} id={"mban-unit-"+u.id} key={u.id}><button type="button" className="mban-unit-copy mb-m8-unit-pick" aria-pressed={chartUnit===u.id} onClick={()=>setChartUnit(old=>old===u.id?"":u.id)} aria-label={u.name+", "+pct(u.accuracy)+" accuracy, "+fmt(u.unique_questions)+" unique questions, "+fmt(u.incorrect)+" incorrect responses"}><div className="mban-unit-label"><strong>{u.name}</strong><b data-text-tone={sampleTone(u)}>{pct(u.accuracy)}</b></div><Bar value={u.accuracy} tone={sampleTone(u)}/><small>{fmt(u.unique_questions)} unique · {fmt(u.incorrect)} wrong · {sampleLabel(u)}</small></button><button type="button" className="mban-btn" disabled={busy||u.total===0} onClick={()=>void drill(code,u.id)} aria-label={"Practise "+u.name}><Play size={13}/> Practise</button></div>)}</div>:<Empty>No units configured for this paper.</Empty>}
 </Panel>
 <Panel id="difficulty" title="Difficulty Analysis" summary="Easy · Moderate · Difficult" icon={<BarChart3 size={18}/>} {...panelProps}>
 {difficulty.map(d=><div className="mban-stat-row mban-difficulty-row" data-m8-active={chartDifficulty===d.difficulty} key={d.difficulty}><button type="button" className="mban-difficulty-label mb-m8-difficulty-pick" aria-pressed={chartDifficulty===d.difficulty} onClick={()=>setChartDifficulty(old=>old===d.difficulty?"":d.difficulty)} aria-label={d.difficulty+", "+pct(d.accuracy)+" accuracy, "+fmt(d.answered)+" graded answers"}><strong>{d.difficulty==="easy"?"Easy":d.difficulty==="moderate"?"Moderate":"Difficult"}</strong><b data-text-tone={accuracyTone(d.accuracy)}>{pct(d.accuracy)}</b></button><Bar value={d.accuracy} tone={accuracyTone(d.accuracy)}/><small className="mban-difficulty-counts">{d.answered>0?fmt(d.answered)+" graded · "+fmt(d.answered-d.incorrect)+" correct · "+fmt(d.incorrect)+" wrong":"0 graded · No accuracy data"}</small><button type="button" className="mban-btn mban-difficulty-practice" disabled={busy||!code} onClick={()=>void drill(code,undefined,d.difficulty)}>Practise</button></div>)}
 {unclassified>0&&<small className="mban-note">{fmt(unclassified)} graded answers have no recognised difficulty tag and are excluded from these three categories.</small>}
 </Panel>
 <Panel id="speed" title="Speed vs Accuracy" summary={timing?.timed?fmt(timing.timed)+" timed answers":"No recorded timings"} icon={<Clock3 size={18}/>} {...panelProps}>
 {timing&&timing.timed>0?<>{([{n:"Fast correct",v:timing.fast_correct,tone:"good"},{n:"Slow correct",v:timing.slow_correct,tone:"primary"},{n:"Fast incorrect",v:timing.fast_incorrect,tone:"warn"},{n:"Slow incorrect",v:timing.slow_incorrect,tone:"bad"}]).map(t=><div className="mban-stat-row" key={t.n}><div><strong>{t.n}</strong><b>{pct(cov(t.v,timing.timed))}</b></div><Bar value={cov(t.v,timing.timed)} tone={t.tone}/><small>{fmt(t.v)} responses</small></div>)}</>:<Empty>No recorded question timing with an applicable timed-test benchmark for this selection.</Empty>}
 </Panel>
 </div></>}
 {tab==="syllabus"&&<section className="mban-syllabus-redesign mban-locked-syllabus">
 <div className="mban-syllabus-top"><h2>Syllabus Coverage</h2><div className="mban-paper-switch" role="group" aria-label="Select paper">{papers.map(p=><button type="button" key={p.paper_code} aria-pressed={code===p.paper_code} onClick={()=>choosePaper(p.paper_code)}>{p.paper_code==="PAPER_1"?"Paper 1":p.paper_code==="PAPER_2"?"Paper 2":p.paper_name}{p.paper_code!=="PAPER_1"&&<span> · {p.subject_name}</span>}</button>)}</div></div>
 {selectedPaper&&selectedPaper.total>0?<section className="mban-card mban-locked-summary"><div><small>Question coverage</small><strong>{coveragePct(cov(selectedPaper.attempted,selectedPaper.total))}</strong></div><div className="mban-locked-summary-progress"><div><small>{fmt(selectedPaper.attempted)}/{fmt(selectedPaper.total)} attempted</small><small>{fmt(Math.max(0,selectedPaper.total-selectedPaper.attempted))} remaining</small></div><Bar value={cov(selectedPaper.attempted,selectedPaper.total)}/><small>{completedCoverage} units completed</small></div></section>:<section className="mban-card mban-locked-empty-paper"><strong>{selectedPaper?.subject_name||"Question bank"}</strong><small>Coming soon</small></section>}
 <div className="mban-coverage-controls"><div className="mban-coverage-filters" role="group" aria-label="Filter units by question coverage">
 {([{id:"all",label:"All"},{id:"not-started",label:"Not Started"},{id:"in-progress",label:"In Progress"},{id:"completed",label:"Completed"}] as const).map(f=><button type="button" key={f.id} aria-pressed={coverageFilter===f.id} onClick={()=>{setCoverageFilter(f.id);setOpen("")}}>{f.label}</button>)}
 </div><select className="mban-coverage-sort" aria-label="Sort units by coverage" value={coverageSort} onChange={e=>{setCoverageSort(e.target.value as "syllabus"|"weakest");setOpen("")}}><option value="syllabus">Syllabus order</option><option value="weakest">Lowest coverage first</option></select></div>
 <p className="mb-filter-count" aria-live="polite">{visibleCoverage.length} matching units{coverageFilter!=="all"||coverageSort!=="syllabus"?<> · <button type="button" className="mb-filter-inline-reset" onClick={()=>{setCoverageFilter("all");setCoverageSort("syllabus");setOpen("")}}>Reset filters</button></>:null}</p>
 <div className="mban-syllabus-grid" data-m8-group="syllabus-coverage">
 {visibleCoverage.map(u=>{const id="coverage-"+u.id,expanded=open===id,p=cov(u.covered,u.total),unitTopics=(data.topics||[]).filter(t=>t.unit_id===u.id&&t.total>0);return <article key={u.id} className="mban-card mban-coverage mban-locked-unit" data-status={u.status} data-expanded={expanded} id={"mban-"+id}>
 <div className="mban-locked-unit-top"><span className="mban-unit-number">{String(u.displayNumber).padStart(2,"0")}</span>{u.total>0?<b>{coveragePct(p)}</b>:<LockKeyhole size={15} aria-label="Coming soon"/>}{unitTopics.length>0&&<button type="button" className="mban-coverage-expand-btn" aria-label={(expanded?"Collapse":"Expand")+" topics for "+u.name} aria-expanded={expanded} aria-controls={"mban-topics-"+u.id} onClick={()=>toggle(id)}><ChevronDown size={16} className={expanded?"mban-turned":""}/></button>}</div>
 <strong className="mban-coverage-unit-title">{u.name}</strong>
 {u.total<=0?<div className="mban-locked-unit-status">Coming soon</div>:<><Bar value={p} tone={u.status==="completed"?"good":"primary"}/><small className="mban-locked-count">{fmt(u.covered)}/{fmt(u.total)} attempted</small>{u.status==="completed"?<div className="mban-locked-unit-status"><CheckCircle2 size={13}/>Completed</div>:<button type="button" className="mban-locked-practice" disabled={busy||!code} onClick={()=>void drill(code,u.id,undefined,true)} aria-label={"Practise unattempted questions in "+u.name}><Play size={13}/>Practise</button>}</>}
 {expanded&&unitTopics.length>0&&<div className="mban-topic-expand" id={"mban-topics-"+u.id}><strong>Topic-wise Coverage</strong>{unitTopics.map(t=><div className="mban-stat-row" key={t.id}><div><strong>{t.name}</strong><b>{fmt(t.covered)}/{fmt(t.total)}</b></div><Bar value={cov(t.covered,t.total)} tone={t.covered>=t.total?"good":"primary"}/></div>)}</div>}
 </article>})}
 </div>
 {!visibleCoverage.length&&<div className="mban-card"><Empty>{units.length?"No units in this category.":"No syllabus units configured for this paper."}</Empty></div>}
 </section>}
 </>}
 </div></main>
}
