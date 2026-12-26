"use client";

import Link from "next/link";
import { Inter } from "next/font/google";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Activity, ArrowRight, BookOpen, Bookmark, CalendarDays, ChevronDown, ChevronRight, ClipboardCheck, Clock3, ExternalLink, GraduationCap, House, LifeBuoy, LogOut, NotebookPen, Radio, RefreshCw, SlidersHorizontal, Target, UserRound } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import theme from "@/app/styles/design-system.module.css";
import s from "./dashboard-home.module.css";

const inter=Inter({subsets:["latin"],display:"swap"});
type Overall={completed_tests:number;unique_questions_attempted:number;answered_responses:number;accuracy:number|null};
type Unit={id:string;name:string;paper_name:string;attempted:number;incorrect:number;accuracy:number|null};
type Attempt={id:string;title:string;started_at:string;submitted_at:string|null;score:number|null;max_score:number|null;correct_count?:number|null;incorrect_count?:number|null};
type Analytics={overall:Overall;papers:{paper_code:string;paper_name:string;subject_name:string}[];units:Unit[];consistency:{activity_date:string;questions:number}[];attempts:Attempt[]};
type Coverage={papers:{paper_code:string;paper_name:string;subject_name:string;total_questions:number;attempted_questions:number}[]};
type Profile={subject:string|null;goal:string|null;cycle:string|null};
type Notice={id:number;title:string;source_url:string};
type Goals={questions:number;mocks:number};
type Revision={incorrect:number;bookmarks:number;eligible:number};
const nav=[{href:"/dashboard",label:"Home",Icon:House},{href:"/practice",label:"Practice",Icon:BookOpen},{href:"/analytics",label:"Analytics",Icon:Activity},{href:"/personal-notebook",label:"Notebook",Icon:NotebookPen},{href:"/live-test",label:"Live tests",Icon:Radio}];
const fmt=(n:number|null|undefined)=>n==null||!Number.isFinite(Number(n))?"—":Number(n).toLocaleString("en-IN",{maximumFractionDigits:1});
const dateFormat=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"});
const istDate=(value:Date|string)=>{const p=dateFormat.formatToParts(typeof value==="string"?new Date(value):value);return ["year","month","day"].map(type=>p.find(x=>x.type===type)?.value||"").join("-");};
const dayNum=(key:string)=>Date.parse(key+"T00:00:00Z")/86400000;
const fromDay=(n:number)=>new Date(n*86400000).toISOString().slice(0,10);
const dateLabel=(key:string)=>new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(key+"T00:00:00Z"));
const percent=(value:number,total:number)=>total>0?Math.max(0,Math.min(100,value/total*100)):0;
function Track({value,total,label}:{value:number;total:number;label:string}){
 return <div className={s.track} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(total,Math.max(0,value))} aria-valuetext={value+" of "+total}><span data-done={value>=total} style={{width:percent(value,total)+"%"}}/></div>;
}
function Brand(){return <Link href="/dashboard" className={s.brand}><span className={s.mark} aria-hidden="true">M</span>Mock Buddy</Link>;}

export default function StudyDesk(){
 const router=useRouter();
 const [name,setName]=useState("Student");
 const [profile,setProfile]=useState<Profile|null>(null);
 const [analytics,setAnalytics]=useState<Analytics|null>(null);
 const [coverage,setCoverage]=useState<Coverage|null>(null);
 const [goals,setGoals]=useState<Goals|null>(null);
 const [revision,setRevision]=useState<Revision|null>(null);
 const [revisionLoading,setRevisionLoading]=useState(false);
 const [recentResults,setRecentResults]=useState<Attempt[]|null>(null);
 const [revisionError,setRevisionError]=useState("");
 const [examDate,setExamDate]=useState<string|null>(null);
 const [scheduleError,setScheduleError]=useState(false);
 const [notices,setNotices]=useState<Notice[]|null>(null);
 const [loading,setLoading]=useState(true);
 const [refreshing,setRefreshing]=useState(false);
 const [error,setError]=useState("");
 const [actionError,setActionError]=useState("");
 const [starting,setStarting]=useState(false);
 const [editing,setEditing]=useState(false);
 const [draft,setDraft]=useState(50);
 const [saving,setSaving]=useState(false);
 const [goalError,setGoalError]=useState("");
 const [signingOut,setSigningOut]=useState(false);
 const [accountError,setAccountError]=useState("");
 const [today,setToday]=useState("");
 const loadBusy=useRef(false);
 const actionBusy=useRef(false);
 const goalBusy=useRef(false);
 const account=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{
  function outside(e:PointerEvent){if(e.target instanceof Node&&!account.current?.contains(e.target))account.current?.removeAttribute("open");}
  function escape(e:KeyboardEvent){if(e.key==="Escape"&&account.current?.open){account.current.open=false;account.current.querySelector("summary")?.focus();}}
  document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);
  return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape);};
 },[]);
 async function load(initial=false){
  if(loadBusy.current)return;loadBusy.current=true;
  if(initial)setLoading(true);else setRefreshing(true);
  setError("");setActionError("");setToday(istDate(new Date()));
  try{
   const db=createSupabaseBrowserClient();
   const {data:{user},error:authError}=await db.auth.getUser();
   if(authError||!user){router.replace("/login");return;}
   if(user.user_metadata?.onboarding_completed!==true){router.replace("/onboarding");return;}
   setName(String(user.user_metadata?.full_name||user.user_metadata?.name||user.email?.split("@")[0]||"Student").trim()||"Student");
   setRevisionLoading(true);setRevisionError("");
   void Promise.resolve(db.rpc("student_get_personal_notebook")).then(({data,error})=>{
    const n=data as {incorrect?:{id:string}[];bookmarks?:{id:string}[]}|null;
    if(error||!Array.isArray(n?.incorrect)||!Array.isArray(n?.bookmarks)){setRevision(null);return;}
    setRevision({incorrect:n.incorrect.length,bookmarks:n.bookmarks.length,eligible:new Set([...n.incorrect,...n.bookmarks].map(q=>q.id)).size});
   }).catch(()=>setRevision(null)).finally(()=>setRevisionLoading(false));
   const [pref,stats,bank,targets,news,results]=await Promise.all([
    db.from("student_exam_preferences").select("selected_subject_id,qualification_goal,target_exam_cycle,subjects(name)").eq("student_id",user.id).limit(1).maybeSingle(),
    db.rpc("student_get_analytics_v2",{p_from:null,p_to:null}),
    db.rpc("student_get_syllabus_tracker"),
    db.from("student_daily_targets").select("daily_mock_target,daily_question_target").eq("student_id",user.id).maybeSingle(),
    db.from("nta_ugcnet_notices").select("id,title,source_url").eq("is_active",true).order("source_order",{ascending:true}).limit(6),
    db.from("test_attempts").select("id,started_at,submitted_at,score,max_score,tests(title)").eq("student_id",user.id).not("submitted_at","is",null).order("submitted_at",{ascending:false}).limit(3)
   ]);
   setRecentResults(results.error?null:(results.data||[]).map((row:any)=>({id:row.id,title:(Array.isArray(row.tests)?row.tests[0]?.title:row.tests?.title)||"Completed test",started_at:row.started_at,submitted_at:row.submitted_at,score:row.score,max_score:row.max_score})));
   const p=pref.data as any;
   setProfile(pref.error||!p?null:{subject:Array.isArray(p.subjects)?p.subjects[0]?.name??null:p.subjects?.name??null,goal:p.qualification_goal,cycle:p.target_exam_cycle});
   const a=stats.data as Analytics|null;
   setAnalytics(!stats.error&&a?.overall&&Array.isArray(a.consistency)?{...a,attempts:Array.isArray(a.attempts)?a.attempts:[]}:null);
   const b=bank.data as Coverage|null;
   setCoverage(!bank.error&&Array.isArray(b?.papers)?b:null);
   const g=targets.error?null:{questions:Number(targets.data?.daily_question_target??50),mocks:Number(targets.data?.daily_mock_target??1)};
   setGoals(g);if(g)setDraft(g.questions);
   setNotices(news.error?null:(news.data||[]) as Notice[]);
   if(pref.error||stats.error||bank.error||targets.error||news.error)setError("Some information is unavailable. You can still practise or refresh your desk.");
   setExamDate(null);setScheduleError(Boolean(pref.error));
   if(!pref.error&&p?.selected_subject_id&&p?.target_exam_cycle){
    const schedule=await db.from("subject_exam_schedules").select("exam_date").eq("exam_cycle",p.target_exam_cycle).eq("subject_id",p.selected_subject_id).maybeSingle();
    setScheduleError(Boolean(schedule.error));if(!schedule.error)setExamDate(schedule.data?.exam_date||null);
   }
  }catch{setError("Your study desk could not be loaded. Refresh to try again.");}
  finally{loadBusy.current=false;setLoading(false);setRefreshing(false);}
 }
 useEffect(()=>{void load(true);},[]);
 async function saveGoal(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(goalBusy.current||!goals||!Number.isInteger(draft)||draft<0||draft>1000)return;
  goalBusy.current=true;setSaving(true);setGoalError("");
  try{
   const db=createSupabaseBrowserClient();const {data:{user},error:authError}=await db.auth.getUser();if(authError||!user)throw new Error("Sign-in required");
   const {error}=await db.from("student_daily_targets").upsert({student_id:user.id,daily_question_target:draft,daily_mock_target:goals.mocks,updated_at:new Date().toISOString()},{onConflict:"student_id"});
   if(error)throw error;setGoals({...goals,questions:draft});setEditing(false);
  }catch{setGoalError("Could not save your goal. Please try again.");}
  finally{goalBusy.current=false;setSaving(false);}
 }
 async function startFocus(unit:Unit,paperCode:string){
  if(actionBusy.current)return;actionBusy.current=true;setStarting(true);setActionError("");
  try{
   const db=createSupabaseBrowserClient();
   const {data,error}=await db.rpc("student_start_analytics_focused_practice",{p_paper_code:paperCode,p_unit_id:unit.id,p_difficulty:null,p_question_count:50,p_duration_seconds:3000});
   if(error||!data?.test_id||!data?.attempt_id)throw new Error("Practice unavailable");
   router.push("/practice/session?"+new URLSearchParams({test:data.test_id,attempt:data.attempt_id,minutes:String(Math.ceil(Number(data.duration_seconds||3000)/60))}).toString());
  }catch{setActionError("A focused set could not be started. Try again or build your own test.");actionBusy.current=false;setStarting(false);}
 }
 async function startRevision(){
  if(actionBusy.current||revisionLoading)return;actionBusy.current=true;setStarting(true);setRevisionError("");
  try{
   const db=createSupabaseBrowserClient();
   const {data,error}=await db.rpc("student_start_smart_quiz");
   if(error||!data?.test_id||!data?.attempt_id)throw new Error("No eligible questions");
   router.push("/practice/session?"+new URLSearchParams({test:data.test_id,attempt:data.attempt_id,minutes:String(Math.ceil(Number(data.duration_seconds||60)/60))}).toString());
  }catch{setRevisionError("A Smart Quiz could not be started. Review your notebook or try again.");actionBusy.current=false;setStarting(false);}
 }
 async function signOut(){
  if(signingOut)return;setSigningOut(true);setAccountError("");
  try{const {error}=await createSupabaseBrowserClient().auth.signOut();if(error)throw error;window.location.assign("/login");}
  catch{setAccountError("Could not log out. Try again.");setSigningOut(false);}
 }
 const first=name.split(/\s+/)[0]||"Student";
 const initials=name.split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase();
 const overall=analytics?.overall;
 const hasHistory=Boolean(overall&&Number(overall.completed_tests)>0);
 const weak=(analytics?.units||[]).filter(u=>Number(u.attempted)>=5&&Number(u.incorrect)>0&&u.accuracy!=null&&Number.isFinite(Number(u.accuracy))&&Number(u.accuracy)<80).sort((a,b)=>Number(a.accuracy)-Number(b.accuracy)||Number(b.attempted)-Number(a.attempted))[0];
 const focusPaper=weak?analytics?.papers?.find(p=>p.paper_name===weak.paper_name)?.paper_code:undefined;
 const dayCount=examDate&&today&&/^\d{4}-\d{2}-\d{2}$/.test(examDate)?dayNum(examDate)-dayNum(today):null;
 const days=today?Array.from({length:7},(_,i)=>fromDay(dayNum(today)-6+i)):[];
 const daily=new Map((analytics?.consistency||[]).map(row=>[row.activity_date,Number(row.questions)||0]));
 const questionsToday=analytics?daily.get(today)||0:null;
 const activeDays=analytics?days.filter(day=>(daily.get(day)||0)>0).length:null;
 const weeklyMax=Math.max(1,...days.map(day=>daily.get(day)||0));
 const goalPercent=goals&&goals.questions>0&&questionsToday!==null?percent(questionsToday,goals.questions):null;
 const recent=recentResults??[];
 function weeklyAccuracy(offset:number){
  if(!analytics||!today)return null;
  const end=dayNum(today)-offset, start=end-6;
  let correct=0,incorrect=0;
  for(const attempt of analytics.attempts){
   const date=attempt.submitted_at||attempt.started_at;
   if(!date||attempt.correct_count==null||attempt.incorrect_count==null)continue;
   const day=dayNum(istDate(date));
   if(day>=start&&day<=end){correct+=Number(attempt.correct_count);incorrect+=Number(attempt.incorrect_count);}
  }
  const total=correct+incorrect;
  return total>=20&&Number.isFinite(total)?Math.round(1000*correct/total)/10:null;
 }
 const thisWeek=weeklyAccuracy(0),lastWeek=weeklyAccuracy(7);
 const change=thisWeek!==null&&lastWeek!==null?Math.round((thisWeek-lastWeek)*10)/10:null;
 const safeNotices=(notices||[]).filter(n=>/^https?:\/\//i.test(n.source_url));
 return <div className={`${theme.theme} ${inter.className} ${s.page}`}>
  <header className={s.header}><div className={s.headerInner}><Brand/><nav className={s.nav} aria-label="Student navigation">{nav.map(({href,label,Icon})=><Link key={href} href={href} aria-current={href==="/dashboard"?"page":undefined}><Icon size={19} aria-hidden="true"/><span>{label}</span></Link>)}</nav><details ref={account} className={s.account}><summary aria-label="Account menu"><span className={s.avatar}>{initials||"S"}</span><span className={s.accountName}>{first}</span><ChevronDown size={16} aria-hidden="true"/></summary><div className={s.menu}><Link href="/profile"><UserRound size={18}/> My profile</Link><Link href="/mentorship"><GraduationCap size={18}/> Mentorship</Link><Link href="/contact"><LifeBuoy size={18}/> Help & support</Link><button type="button" disabled={signingOut} onClick={()=>void signOut()}><LogOut size={18}/>{signingOut?"Logging out…":"Log out"}</button>{accountError&&<p className={s.inlineError} role="alert">{accountError}</p>}</div></details></div></header>
  {loading?<main className={s.loading} role="status"><RefreshCw size={20} className={s.spin}/> Preparing your dashboard…</main>:<main className={s.content}>
   <div className={s.welcome}><div><div className={s.date}>{today?dateLabel(today):"Your dashboard"}</div><h1>{analytics&&!hasHistory?"Let's get started, ":"Welcome back, "}{first}.</h1><p>Every practice session brings you a little closer to your goal.</p></div><Link className={s.examTag} href="/profile"><GraduationCap size={22}/><span><strong>UGC NET{profile?.subject?" · "+profile.subject:""}</strong><small>{[profile?.goal,profile?.cycle].filter(Boolean).join(" · ")||"Your exam preferences"}</small></span><ChevronRight size={18}/></Link></div>
   {error&&<div className={s.error} role="alert">{error}<button className={s.secondary} type="button" disabled={refreshing||editing||saving||starting} onClick={()=>void load()}>Retry</button></div>}
   <section className={s.start} aria-labelledby="start-heading">
    <div className={s.startCopy}><span className={s.kicker}><Target size={16}/> YOUR NEXT STEP</span><h2 id="start-heading">{weak&&focusPaper?"Strengthen "+weak.name+".":analytics&&!hasHistory?"Your first test starts here.":"Ready for your next test?"}</h2><p>{weak&&focusPaper?"Your recorded accuracy in this unit is "+fmt(weak.accuracy)+"%. A focused set can help you improve.":"Choose a quick practice set or create a test around the topics you want to master."}</p>
      <div className={s.actions}>{weak&&focusPaper?<button className={s.primary} type="button" disabled={starting||refreshing} onClick={()=>void startFocus(weak,focusPaper)}>{starting?"Preparing test…":"Start focused practice"}<ArrowRight size={18}/></button>:<Link className={s.primary} href="/practice">Start practice <ArrowRight size={18}/></Link>}<Link className={s.secondary} href="/practice/build-test">Build my test</Link></div>
      {actionError&&<p className={s.inlineError} role="alert">{actionError}</p>}
    </div>
    <div className={s.today}><div className={s.todayHead}><h3>Today's goal</h3><button className={s.textButton} type="button" disabled={!goals||saving||refreshing} aria-expanded={editing} onClick={()=>{if(goals)setDraft(goals.questions);setGoalError("");setEditing(v=>!v)}}>{editing?"Close":"Edit"}</button></div><div className={s.goalVisual}>{goalPercent!==null&&<div className={s.goalRing} role="progressbar" aria-label="Daily question goal" aria-valuemin={0} aria-valuemax={goals!.questions} aria-valuenow={Math.min(questionsToday!,goals!.questions)}><svg viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="40" fill="none" stroke="#DCE3F5" strokeWidth="8"/><circle cx="48" cy="48" r="40" fill="none" stroke={goalPercent>=100?"#15803D":"#3046B8"} strokeWidth="8" strokeLinecap="round" pathLength="100" strokeDasharray={goalPercent+" 100"} transform="rotate(-90 48 48)"/></svg><strong aria-hidden="true">{Math.round(goalPercent)}%</strong></div>}<div><b className={s.goalNumber}>{fmt(questionsToday)}{goals&&goals.questions>0?<small> / {fmt(goals.questions)}</small>:null}</b><p>Questions practised today</p><p className={s.goalMessage}>{questionsToday===null?"Activity unavailable":goals?.questions===0?"Practise at your own pace":goalPercent===100?"Goal reached!":goals&&questionsToday!==null?fmt(Math.max(0,goals.questions-questionsToday))+" to reach your goal":""}</p></div></div>{editing&&<form className={s.goalEdit} onSubmit={saveGoal}><label>Questions per day<input type="number" min={0} max={1000} step={1} required value={Number.isNaN(draft)?"":draft} onChange={e=>setDraft(e.target.valueAsNumber)}/></label><p>Use 0 to switch off the goal.</p>{goalError&&<p className={s.inlineError} role="alert">{goalError}</p>}<button className={s.primary} type="submit" disabled={saving}>{saving?"Saving…":"Save goal"}</button></form>}</div>
   </section>
   <section aria-labelledby="practice-heading" className={s.practice}><div className={s.sectionHead}><h2 id="practice-heading">Choose your practice</h2><Link href="/practice" className={s.link}>All practice <ChevronRight size={17}/></Link></div><div className={s.tiles}>
   {[{href:"/practice",label:"Quick practice",description:"Short sets & full-length mocks",Icon:BookOpen,tone:"indigo"},{href:"/practice/build-test",label:"Build your own test",description:"Your topics, questions & time",Icon:SlidersHorizontal,tone:"teal"},{href:"/personal-notebook",label:"Revise & improve",description:"Incorrect & saved questions",Icon:NotebookPen,tone:"violet"},{href:"/live-test",label:"Live tests",description:"Scheduled exam-style tests",Icon:Radio,tone:"amber"}].map(({href,label,description,Icon,tone})=><Link key={href} href={href} className={s.tile} data-tone={tone}><span className={s.tileIcon}><Icon size={24} aria-hidden="true"/></span><span className={s.tileCopy}><strong>{label}</strong><small>{description}</small></span><ArrowRight className={s.tileArrow} size={17} aria-hidden="true"/></Link>)}</div></section>
   <section className={s.reviewStrip} aria-labelledby="review-heading"><span className={s.revisionIcon}><Bookmark size={25}/></span><div className={s.reviewCopy}><h2 id="review-heading">Turn mistakes into improvement.</h2><p>{revisionLoading?"Loading your revision material…":revision?revision.eligible>0?fmt(revision.eligible)+" unique incorrect or bookmarked questions available for revision.":"Your revision material will grow as you attempt tests.":"Open your notebook to review previous questions."}</p>{revisionError&&<p className={s.inlineError} role="alert">{revisionError}</p>}</div>{revision&&!revisionLoading&&revision.eligible>0?<button className={s.primary} type="button" disabled={starting||refreshing} onClick={()=>void startRevision()}>{starting?"Preparing…":"Start Smart Quiz"}<ArrowRight size={17}/></button>:<Link className={s.secondary} href="/personal-notebook">Open notebook <ArrowRight size={17}/></Link>}</section>
   <section className={s.progress} aria-labelledby="progress-heading"><div className={s.sectionHead}><h2 id="progress-heading">Your progress</h2><Link className={s.link} href="/analytics">View analytics <ChevronRight size={17}/></Link></div><div className={s.progressGrid}>
   <div className={s.panel}><h3>Performance at a glance</h3>{hasHistory&&overall?<div className={s.metrics}>{[{v:fmt(overall.unique_questions_attempted),l:"Questions attempted"},{v:overall.accuracy==null?"—":fmt(overall.accuracy)+"%",l:"Accuracy"},{v:fmt(overall.completed_tests),l:"Tests completed"}].map(m=><div key={m.l}><strong>{m.v}</strong><small>{m.l}</small></div>)}</div>:<p className={s.note}>{analytics?"Your statistics will appear after your first completed test.":"Performance information unavailable."}</p>}{change!==null&&<div className={s.comparison}><strong>Weekly accuracy</strong><div><span>Previous 7 days</span><b>{fmt(lastWeek)}%</b></div><Track value={lastWeek!} total={100} label="Previous week accuracy"/><div><span>Last 7 days</span><b>{fmt(thisWeek)}%</b></div><Track value={thisWeek!} total={100} label="Last week accuracy"/><p className={s.note}>{change>0?"Up "+fmt(change)+" percentage points.":change<0?"Down "+fmt(Math.abs(change))+" percentage points.":"Accuracy is steady."} Question mix may differ.</p></div>}</div>
   <div className={s.panel}><div className={s.panelHead}><h3>Last 7 days</h3><span>{activeDays===null?"—":activeDays+" active days"}</span></div>{analytics?<div className={s.weekBars} role="list" aria-label="Unique questions practised in the last seven days">{days.map(day=>{const n=daily.get(day)||0;return <div className={s.weekBar} role="listitem" key={day} data-today={day===today} aria-label={dateLabel(day)+": "+n+" questions"}><span>{fmt(n)}</span><div className={s.barWell}><i style={{height:n>0?Math.max(4,n/weeklyMax*100)+"%":"0%"}}/></div><small>{day===today?"Today":new Intl.DateTimeFormat("en-IN",{weekday:"short",timeZone:"UTC"}).format(new Date(day+"T00:00:00Z"))}</small></div>})}</div>:<p className={s.note}>Activity information unavailable.</p>}</div>
   <div className={s.panel}><h3>Question-bank coverage</h3>{coverage?.papers.length?<div className={s.coverage}>{coverage.papers.map(p=><div key={p.paper_code}><div className={s.coverageLabel}><span>{p.paper_code==="PAPER_1"?"Paper 1":p.subject_name}</span><b>{fmt(p.attempted_questions)} / {fmt(p.total_questions)}</b></div>{Number(p.total_questions)>0&&<Track value={Number(p.attempted_questions)} total={Number(p.total_questions)} label={p.subject_name+" question coverage"}/>}</div>)}</div>:<p className={s.note}>Question coverage unavailable.</p>}<p className={s.note}>Coverage of available questions, not syllabus mastery.</p></div>
   </div></section>
   <div className={s.bottomGrid}><section className={s.panel} aria-labelledby="results-heading"><div className={s.panelHead}><h2 id="results-heading">Recent results</h2><Link className={s.link} href="/analytics">Analytics <ChevronRight size={16}/></Link></div>{recent.length?recent.map(a=><Link className={s.resultRow} key={a.id} href={"/practice/result?"+new URLSearchParams({attempt:a.id}).toString()}><ClipboardCheck size={20}/><span><strong>{a.title}</strong><small>{a.submitted_at?dateLabel(istDate(a.submitted_at)):"Completed"}</small></span><b>{a.score!=null&&a.max_score!=null?fmt(a.score)+"/"+fmt(a.max_score):"View"}</b><ChevronRight size={16}/></Link>):<p className={s.note}>{recentResults===null?"Results unavailable.":"Complete a test to review your results here."}</p>}</section>
   <section className={s.panel} aria-labelledby="exam-heading"><div className={s.panelHead}><h2 id="exam-heading">My exam</h2><Link className={s.link} href="/profile">Edit <ChevronRight size={16}/></Link></div><div className={s.examInfo}><CalendarDays size={25}/><div><strong>{dayCount!==null&&dayCount>0?dayCount+" days to go":dayCount===0?"Exam day":profile?.cycle||"Choose exam cycle"}</strong><p>{scheduleError?"Schedule unavailable":examDate?dateLabel(examDate)+(dayCount!==null&&dayCount<0?" · Date passed":""):"Exact date not available"}</p></div></div><details className={s.notices}><summary>Official exam notices <ChevronDown size={17}/></summary>{safeNotices.length?safeNotices.map(n=><a key={n.id} href={n.source_url} target="_blank" rel="noopener noreferrer">{n.title}<ExternalLink size={15}/></a>):<p className={s.note}>{notices===null?"Notices unavailable.":"No notices loaded."}</p>}<a href="https://ugcnet.nta.nic.in/" target="_blank" rel="noopener noreferrer">Official NTA website <ExternalLink size={15}/></a></details></section></div>
   <footer className={s.footer}><span>Mock Buddy · Practice. Improve. Achieve.</span><button className={s.textButton} type="button" disabled={refreshing||saving||editing||starting} onClick={()=>void load()}><RefreshCw size={15} className={refreshing?s.spin:undefined}/>{refreshing?"Refreshing…":"Refresh dashboard"}</button></footer>
  </main>}
 </div>;
}
