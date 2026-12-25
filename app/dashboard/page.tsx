"use client";

import Link from "next/link";
import { Inter } from "next/font/google";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Activity, ArrowRight, BookOpen, Bookmark, CalendarDays, ChevronDown, ChevronRight, ClipboardCheck, Clock3, ExternalLink, GraduationCap, House, LifeBuoy, LogOut, NotebookPen, Radio, RefreshCw, SlidersHorizontal, Target, UserRound } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import theme from "@/app/styles/design-system.module.css";
import s from "./study-desk.module.css";

const inter=Inter({subsets:["latin"],display:"swap"});
type Overall={completed_tests:number;unique_questions_attempted:number;answered_responses:number;accuracy:number|null};
type Unit={id:string;name:string;paper_name:string;attempted:number;incorrect:number;accuracy:number|null};
type Attempt={id:string;title:string;started_at:string;submitted_at:string|null;score:number|null;max_score:number|null;correct_count?:number|null;incorrect_count?:number|null};
type Analytics={overall:Overall;papers:{paper_code:string;paper_name:string;subject_name:string}[];units:Unit[];consistency:{activity_date:string;questions:number}[];attempts:Attempt[]};
type Coverage={papers:{paper_code:string;paper_name:string;subject_name:string;total_questions:number;attempted_questions:number}[]};
type Profile={subject:string|null;goal:string|null;cycle:string|null};
type Notice={id:number;title:string;source_url:string};
type Goals={questions:number;mocks:number};
type Revision={incorrect:number;bookmarks:number;unresolved:number};
const nav=[{href:"/dashboard",label:"Study desk",Icon:House},{href:"/practice",label:"Practice",Icon:BookOpen},{href:"/analytics",label:"Performance",Icon:Activity},{href:"/personal-notebook",label:"Notebook",Icon:NotebookPen},{href:"/live-test",label:"Live tests",Icon:Radio}];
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
    const n=data as {incorrect?:{correctCount?:number}[];bookmarks?:unknown[]}|null;
    if(error||!Array.isArray(n?.incorrect)||!Array.isArray(n?.bookmarks)){setRevision(null);return;}
    setRevision({incorrect:n.incorrect.length,bookmarks:n.bookmarks.length,unresolved:n.incorrect.filter(q=>Number(q.correctCount??0)===0).length});
   }).catch(()=>setRevision(null)).finally(()=>setRevisionLoading(false));
   const [pref,stats,bank,targets,news]=await Promise.all([
    db.from("student_exam_preferences").select("selected_subject_id,qualification_goal,target_exam_cycle,subjects(name)").eq("student_id",user.id).limit(1).maybeSingle(),
    db.rpc("student_get_analytics_v2",{p_from:null,p_to:null}),
    db.rpc("student_get_syllabus_tracker"),
    db.from("student_daily_targets").select("daily_mock_target,daily_question_target").eq("student_id",user.id).maybeSingle(),
    db.from("nta_ugcnet_notices").select("id,title,source_url").eq("is_active",true).order("source_order",{ascending:true}).limit(6)
   ]);
   const p=pref.data as any;
   setProfile(pref.error||!p?null:{subject:Array.isArray(p.subjects)?p.subjects[0]?.name??null:p.subjects?.name??null,goal:p.qualification_goal,cycle:p.target_exam_cycle});
   const a=stats.data as Analytics|null;
   setAnalytics(!stats.error&&a?.overall&&Array.isArray(a.consistency)&&Array.isArray(a.attempts)?a:null);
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
 const recent=(analytics?.attempts||[]).slice(0,3);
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
 return <div className={`${theme.theme} ${inter.className} ${s.page}`}><div className={s.shell}>
  <aside className={s.sidebar}><Brand/><div><p className={s.navTitle}>YOUR WORKSPACE</p><nav className={s.nav} aria-label="Student navigation">{nav.map(({href,label,Icon})=><Link key={href} href={href} aria-current={href==="/dashboard"?"page":undefined}><Icon size={20} aria-hidden="true"/>{label}</Link>)}</nav></div><div className={s.sideBottom}><Link href="/profile"><UserRound size={18}/>My profile</Link><Link href="/contact"><LifeBuoy size={18}/>Help & support</Link></div></aside>
  <div className={s.workspace}><header className={s.topbar}><span className={s.topLabel}>My workspace</span><div className={s.mobileBrand}><Brand/></div><details ref={account} className={s.account}><summary aria-label="Account menu"><span className={s.avatar}>{initials||"S"}</span><span className={s.accountName}>{first}</span><ChevronDown size={16} aria-hidden="true"/></summary><div className={s.menu}><Link href="/profile"><UserRound size={17}/> My profile</Link><Link href="/mentorship"><GraduationCap size={17}/> Mentorship</Link><Link href="/contact"><LifeBuoy size={17}/> Help & support</Link><button type="button" onClick={()=>void signOut()} disabled={signingOut}><LogOut size={17}/>{signingOut?"Logging out…":"Log out"}</button>{accountError&&<p className={s.inlineError} role="alert">{accountError}</p>}</div></details></header>
  {loading?<main className={s.loading} role="status"><RefreshCw size={20} className={s.spin} aria-hidden="true"/> Preparing your study desk…</main>:<main className={s.content}>
   <section className={s.intro}><div><span className={s.eyebrow}>{today?dateLabel(today):"Your study desk"}</span><h1>{analytics&&!hasHistory?"Let's get started, ":"Welcome back, "}{first}.</h1><p>{analytics&&!hasHistory?"Start small. Learn what to work on next.":"Make time for one useful practice session."}</p><div className={s.profile}><GraduationCap size={17} aria-hidden="true"/> UGC NET{profile?.subject?" · "+profile.subject:""}{profile?.goal?" · "+profile.goal:""}</div></div><button type="button" className={s.refresh} aria-label="Refresh study desk" disabled={refreshing||saving||editing||starting} onClick={()=>void load()}><RefreshCw size={17} className={refreshing?s.spin:undefined} aria-hidden="true"/><span>{refreshing?"Refreshing…":"Refresh"}</span></button></section>
   {error&&<div className={s.error} role="alert">{error}<button className={s.secondary} type="button" disabled={refreshing||editing||saving||starting} onClick={()=>void load()}>Retry</button></div>}
   <div className={s.grid}>
    <section className={s.hero} aria-labelledby="next-heading"><div><span className={s.eyebrow}><Target size={17} aria-hidden="true"/> YOUR NEXT STEP</span>
    {weak&&focusPaper?<><h2 id="next-heading">Strengthen {weak.name}.</h2><p>You have {fmt(weak.accuracy)}% accuracy over {fmt(weak.attempted)} graded answers in this unit. A focused set can help you revisit it.</p></>:<><h2 id="next-heading">{analytics&&!hasHistory?"Take your first practice test.":"Practise with a purpose."}</h2><p>{analytics&&!hasHistory?"Choose a subject and topic, then answer a short set to start building your performance history.":"Choose a topic to practise today, at a pace that fits your schedule."}</p></>}</div>
    <div className={s.heroActions}>{weak&&focusPaper?<button type="button" className={s.primary} onClick={()=>void startFocus(weak,focusPaper)} disabled={starting||refreshing}>{starting?"Preparing test…":"Start focused practice"}<ArrowRight size={17}/></button>:<Link href="/practice/build-test" className={s.primary}>Build my test <ArrowRight size={17}/></Link>}{weak&&focusPaper?<span className={s.heroLink}>Up to 50 questions · 50 min</span>:<Link className={s.heroLink} href="/practice">All practice options <ChevronRight size={15}/></Link>}</div>{actionError&&<p className={s.heroError} role="alert">{actionError} <Link className={s.heroLink} href="/practice/build-test">Open test builder</Link></p>}
    </section>
    <section className={`${s.panel} ${s.routine}`} aria-labelledby="routine-heading"><div className={s.panelHead}><h2 id="routine-heading">Today's practice</h2><button type="button" className={s.secondary} aria-expanded={editing} disabled={!goals||refreshing||saving} onClick={()=>{if(goals)setDraft(goals.questions);setGoalError("");setEditing(v=>!v);}}>{editing?"Close":"Edit goal"}</button></div>
     <div className={s.dailyVisual}>{goalPercent!==null&&<div className={s.goalRing} role="progressbar" aria-label="Daily question goal" aria-valuemin={0} aria-valuemax={goals!.questions} aria-valuenow={Math.min(questionsToday!,goals!.questions)} aria-valuetext={questionsToday+" of "+goals!.questions+" questions"}><svg viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="40" fill="none" stroke="#E2E8F0" strokeWidth="9"/><circle className={s.ringFill} cx="48" cy="48" r="40" fill="none" stroke={goalPercent>=100?"#15803D":"#3046B8"} strokeWidth="9" strokeLinecap="round" pathLength="100" strokeDasharray={goalPercent+" 100"} transform="rotate(-90 48 48)"/></svg><strong aria-hidden="true">{Math.round(goalPercent)}%</strong></div>}<div className={s.progressSummary}><strong>{fmt(questionsToday)}</strong><span>{goals&&goals.questions>0?"of "+fmt(goals.questions)+" questions":"questions in completed tests"}</span></div></div><p className={s.note}>{questionsToday===null?"Activity information is unavailable.":goals?.questions===0?"No daily goal set. Practise at your own pace.":goals&&questionsToday>=goals.questions?"Daily goal met. Well done.":"Unique questions from completed tests today."}</p>
     {editing&&<form className={s.goalEdit} onSubmit={saveGoal}><label>Questions per day<input type="number" min={0} max={1000} step={1} required value={Number.isNaN(draft)?"":draft} onChange={e=>setDraft(e.target.valueAsNumber)}/></label><p className={s.note}>Use 0 to turn off the goal.</p>{goalError&&<p className={s.inlineError} role="alert">{goalError}</p>}<div className={s.goalButtons}><button type="submit" className={s.primary} disabled={saving}>{saving?"Saving…":"Save goal"}</button><button type="button" className={s.secondary} disabled={saving} onClick={()=>setEditing(false)}>Cancel</button></div></form>}
     {analytics&&<><div className={s.weekHeading}><strong>Last 7 days</strong><span>Unique questions</span></div><div className={s.weekBars} role="list" aria-label="Questions practised during the last seven days">{days.map(day=>{const n=daily.get(day)||0;return <div className={s.weekBar} role="listitem" key={day} data-today={day===today} aria-label={dateLabel(day)+": "+n+" questions"}><span className={s.barValue} aria-hidden="true">{fmt(n)}</span><div className={s.barWell} aria-hidden="true"><span style={{height:n>0?Math.max(5,n/weeklyMax*100)+"%":"3px"}} data-active={n>0}/></div><span className={s.barDay} aria-hidden="true">{day===today?"Today":new Intl.DateTimeFormat("en-IN",{weekday:"short",timeZone:"UTC"}).format(new Date(day+"T00:00:00Z"))}</span></div>})}</div><div className={s.weekSummary}><CalendarDays size={17} aria-hidden="true"/>{activeDays} of 7 days practised</div></>}
    </section>
    <section className={`${s.panel} ${s.practicePanel}`} aria-labelledby="tools-heading"><div className={s.panelHead}><h2 id="tools-heading">Practice your way</h2></div>
     <div className={s.tools}>{[{href:"/practice",label:"Quick practice & mocks",description:"Short sets and published exam-style tests",Icon:BookOpen,tone:"indigo"},{href:"/practice/build-test",label:"Build your own test",description:"Choose your paper, units and duration",Icon:SlidersHorizontal,tone:"teal"},{href:"/personal-notebook",label:"Personal Notebook",description:"Review saved questions and solutions",Icon:NotebookPen,tone:"violet"},{href:"/live-test",label:"Live tests",description:"Find published scheduled tests",Icon:Radio,tone:"amber"}].map(({href,label,description,Icon,tone})=><Link className={s.tool} key={href} href={href} data-tone={tone}><span className={s.toolIcon}><Icon size={21} aria-hidden="true"/></span><span className={s.toolText}><strong>{label}</strong><small>{description}</small></span><ChevronRight size={18} aria-hidden="true"/></Link>)}</div>
     <div className={s.revision}><div className={s.panelHead}><h3>Make mistakes useful</h3><Bookmark size={19} aria-hidden="true"/></div>{revisionLoading?<p className={s.note} role="status">Loading your revision material…</p>:revision?<><div className={s.revisionCounts}><div><strong>{fmt(revision.incorrect)}</strong><span>Previously incorrect</span></div><div><strong>{fmt(revision.bookmarks)}</strong><span>Bookmarked</span></div></div>{revision.unresolved>0||revision.bookmarks>0?<button className={s.primary} type="button" disabled={starting||refreshing} onClick={()=>void startRevision()}>{starting?"Preparing quiz…":"Start Smart Quiz"}<ArrowRight size={17}/></button>:<p className={s.note}>Attempt tests and save questions to build your revision material.</p>}</>:<p className={s.note}>Revision counts unavailable. <Link className={s.link} href="/personal-notebook">Open notebook</Link></p>}{revisionError&&<p className={s.inlineError} role="alert">{revisionError}</p>}</div>
    </section>
    <section className={`${s.panel} ${s.progressPanel}`} aria-labelledby="progress-heading"><div className={s.panelHead}><h2 id="progress-heading">Your progress</h2><Link href="/analytics" className={s.link}>Details <ChevronRight size={16}/></Link></div>
     {hasHistory&&overall?<div className={s.metrics}>{[{value:fmt(overall.unique_questions_attempted),label:"Unique questions"},{value:overall.accuracy==null?"—":fmt(overall.accuracy)+"%",label:"Accuracy"},{value:fmt(overall.completed_tests),label:"Tests completed"}].map(m=><div className={s.metric} key={m.label}><strong>{m.value}</strong><small>{m.label}</small></div>)}</div>:<div className={s.empty}><p>{analytics?"Complete a test to unlock your accuracy and test statistics.":"Performance information unavailable."}</p></div>}
     {change!==null&&<div className={s.weekCompare}><strong>Accuracy over two 7-day periods</strong><div className={s.compareRow}><span>Previous 7 days</span><b>{fmt(lastWeek)}%</b></div><div className={s.track} aria-hidden="true"><span style={{width:lastWeek+"%",background:"#94A3B8"}}/></div><div className={s.compareRow}><span>Last 7 days</span><b>{fmt(thisWeek)}%</b></div><div className={s.track} aria-hidden="true"><span style={{width:thisWeek+"%"}}/></div><p className={s.note}>{change>0?"Up "+fmt(change)+" percentage points.":change<0?"Down "+fmt(Math.abs(change))+" percentage points. Review your mistakes.":"Accuracy is steady."} Based on graded answers in completed UGC NET tests; question mix may differ.</p></div>}
     {coverage?<><div className={s.coverage}>{coverage.papers.map(p=><div className={s.coverageRow} key={p.paper_code}><div className={s.coverageLabel}><span>{p.paper_code==="PAPER_1"?"Paper 1":p.subject_name}</span><span>{fmt(p.attempted_questions)} / {fmt(p.total_questions)}</span></div>{p.total_questions>0&&<Track value={Number(p.attempted_questions)} total={Number(p.total_questions)} label={p.subject_name+" question coverage"}/>}</div>)}</div><p className={s.note}>Question-bank coverage, not syllabus mastery.</p></>:<p className={s.note}>Question coverage unavailable.</p>}
    </section>
    <section className={`${s.panel} ${s.historyPanel}`} aria-labelledby="history-heading"><div className={s.panelHead}><h2 id="history-heading">Recent results</h2><Link href="/analytics" className={s.link}>Analytics <ChevronRight size={16}/></Link></div>{recent.length?<div className={s.history}>{recent.map(a=><Link className={s.historyRow} key={a.id} href={"/practice/result?"+new URLSearchParams({attempt:a.id}).toString()}><ClipboardCheck size={20} aria-hidden="true"/><span className={s.historyCopy}><strong>{a.title||"Practice test"}</strong><small>{a.submitted_at||a.started_at?dateLabel(istDate(a.submitted_at||a.started_at)):"Completed"}</small></span><span className={s.historyScore}>{a.score!=null&&a.max_score!=null?fmt(a.score)+"/"+fmt(a.max_score):"View"}</span><ChevronRight size={16} aria-hidden="true"/></Link>)}</div>:<div className={s.empty}><strong>{analytics?"Your first result belongs here.":"Results unavailable."}</strong><p>{analytics?"Finish a test to revisit its score, solutions and mistakes.":"Refresh to load your history."}</p>{analytics&&<Link href="/practice" className={s.link}>Explore practice <ArrowRight size={16}/></Link>}</div>}</section>
    <section className={`${s.panel} ${s.examPanel}`} aria-labelledby="exam-heading"><div className={s.panelHead}><h2 id="exam-heading">My exam</h2><Link href="/profile" className={s.link}>Edit <ChevronRight size={16}/></Link></div><div className={s.exam}><span className={s.examIcon}><CalendarDays size={22} aria-hidden="true"/></span><div><strong>{dayCount!==null&&dayCount>0?dayCount+" days to go":dayCount===0?"Exam day":profile?.cycle||"Choose exam cycle"}</strong><small>{scheduleError?"Schedule unavailable":examDate?dateLabel(examDate)+(dayCount!==null&&dayCount<0?" · Date passed":""):"Exact date not available"}</small></div></div><details className={s.updates}><summary>Official exam notices <ChevronDown size={17} aria-hidden="true"/></summary>{safeNotices.length?safeNotices.map(n=><a key={n.id} className={s.notice} href={n.source_url} target="_blank" rel="noopener noreferrer"><span>{n.title}</span><ExternalLink size={15} aria-hidden="true"/></a>):<p className={s.note}>{notices===null?"Notices unavailable.":"No notices loaded."}</p>}<a className={s.link} href="https://ugcnet.nta.nic.in/" target="_blank" rel="noopener noreferrer">Official NTA website <ExternalLink size={15}/></a></details></section>
   </div>
  </main>}
  </div>
 </div></div>;
}
