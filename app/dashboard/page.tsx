"use client";

import Link from "next/link";
import { Inter } from "next/font/google";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Activity, ArrowRight, Bell, BookOpen, Bookmark, Check, ChevronDown, ChevronRight, ClipboardCheck, ClipboardList, ExternalLink, GraduationCap, House, Layers, LifeBuoy, LogOut, Megaphone, Minus, NotebookPen, Radio, RefreshCw, SlidersHorizontal, Target, UserRound, X, Zap } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import theme from "@/app/styles/design-system.module.css";
import s from "./dashboard-home.module.css";

const inter=Inter({subsets:["latin"],display:"swap"});
type Overall={completed_tests:number;unique_questions_attempted:number;answered_responses:number;accuracy:number|null};
type Unit={id:string;name:string;paper_name:string;attempted:number;incorrect:number;accuracy:number|null};
type Attempt={id:string;title:string;started_at:string;submitted_at:string|null;score:number|null;max_score:number|null;correct_count?:number|null;incorrect_count?:number|null};
type Analytics={overall:Overall;papers:{paper_code:string;paper_name:string;subject_name:string}[];units:Unit[];consistency:{activity_date:string;questions:number}[];attempts:Attempt[]};
type QuickDistribution={selected:number;papers?:{name:string;count:number}[];units?:{name:string;count:number}[];sources?:{name:string;count:number}[]};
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
 const [distribution,setDistribution]=useState<QuickDistribution|null>(null);
 const [quickLoading,setQuickLoading]=useState(false);
 const [quickError,setQuickError]=useState("");
 const [goals,setGoals]=useState<Goals|null>(null);
 const [revision,setRevision]=useState<Revision|null>(null);
 const [revisionLoading,setRevisionLoading]=useState(false);
 const [recentResults,setRecentResults]=useState<Attempt[]|null>(null);
 const [revisionError,setRevisionError]=useState("");
 const [examDate,setExamDate]=useState<string|null>(null);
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
 const notification=useRef<HTMLDetailsElement>(null);
 const quickDialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  function outside(e:PointerEvent){if(!(e.target instanceof Node))return;for(const item of [account.current,notification.current])if(item&&!item.contains(e.target))item.open=false;}
  function escape(e:KeyboardEvent){if(e.key==="Escape")for(const item of [account.current,notification.current])if(item?.open){item.open=false;item.querySelector("summary")?.focus();}}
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
    const n=data as {incorrect?:{id:string;correctCount?:number}[];bookmarks?:{id:string}[]}|null;
    if(error||!Array.isArray(n?.incorrect)||!Array.isArray(n?.bookmarks)){setRevision(null);return;}
    setRevision({incorrect:n.incorrect.length,bookmarks:n.bookmarks.length,eligible:new Set([...n.incorrect.filter(q=>Number(q.correctCount??0)===0),...n.bookmarks].map(q=>q.id)).size});
   }).catch(()=>setRevision(null)).finally(()=>setRevisionLoading(false));
   const [pref,stats,targets,news,results]=await Promise.all([
    db.from("student_exam_preferences").select("selected_subject_id,qualification_goal,target_exam_cycle,subjects(name)").eq("student_id",user.id).limit(1).maybeSingle(),
    db.rpc("student_get_analytics_v2",{p_from:null,p_to:null}),
    db.from("student_daily_targets").select("daily_mock_target,daily_question_target").eq("student_id",user.id).maybeSingle(),
    db.from("nta_ugcnet_notices").select("id,title,source_url").eq("is_active",true).order("source_order",{ascending:true}).limit(6),
    db.from("test_attempts").select("id,started_at,submitted_at,score,max_score,tests(title)").eq("student_id",user.id).in("status",["submitted","auto_submitted"]).not("submitted_at","is",null).order("submitted_at",{ascending:false}).limit(3)
   ]);
   setRecentResults(results.error?null:(results.data||[]).map((row:any)=>({id:row.id,title:(Array.isArray(row.tests)?row.tests[0]?.title:row.tests?.title)||"Completed test",started_at:row.started_at,submitted_at:row.submitted_at,score:row.score,max_score:row.max_score})));
   const p=pref.data as any;
   setProfile(pref.error||!p?null:{subject:Array.isArray(p.subjects)?p.subjects[0]?.name??null:p.subjects?.name??null,goal:p.qualification_goal,cycle:p.target_exam_cycle});
   const a=stats.data as Analytics|null;
   setAnalytics(!stats.error&&a?.overall&&Array.isArray(a.consistency)?{...a,attempts:Array.isArray(a.attempts)?a.attempts:[]}:null);
   const g=targets.error?null:{questions:Number(targets.data?.daily_question_target??50),mocks:Number(targets.data?.daily_mock_target??1)};
   setGoals(g);if(g)setDraft(g.questions);
   setNotices(news.error?null:(news.data||[]) as Notice[]);
   if(pref.error||stats.error||targets.error||news.error)setError("Some information is unavailable. You can still practise or refresh your desk.");
   setExamDate(null);
   if(!pref.error&&p?.selected_subject_id&&p?.target_exam_cycle){
    const schedule=await db.from("subject_exam_schedules").select("exam_date").eq("exam_cycle",p.target_exam_cycle).eq("subject_id",p.selected_subject_id).maybeSingle();
    if(!schedule.error)setExamDate(schedule.data?.exam_date||null);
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
 useEffect(()=>{if(distribution&&quickDialog.current&&!quickDialog.current.open)quickDialog.current.showModal();},[distribution]);
 async function startQuick(kind:"ten"|"twenty"){
  if(actionBusy.current||quickLoading)return;actionBusy.current=true;setStarting(true);setQuickError("");
  try{
   const db=createSupabaseBrowserClient();const {data,error}=await db.rpc("student_start_quick_practice",{p_kind:kind});
   if(error||!data?.test_id||!data?.attempt_id)throw new Error("Practice unavailable");
   quickDialog.current?.close();setDistribution(null);
   router.push("/practice/session?"+new URLSearchParams({test:data.test_id,attempt:data.attempt_id,minutes:String(Math.ceil(Number(data.duration_seconds||(kind==="ten"?600:1200))/60))}).toString());
  }catch{setQuickError("Quick practice could not start. Try again or build a test.");actionBusy.current=false;setStarting(false);}
 }
 async function previewQuick(){
  if(actionBusy.current||quickLoading)return;actionBusy.current=true;setQuickLoading(true);setQuickError("");
  try{const {data,error}=await createSupabaseBrowserClient().rpc("student_get_quick_practice_distribution",{p_question_count:20});if(error||!data||!Number.isFinite(Number(data.selected))||Number(data.selected)<=0)throw new Error("No questions available");setDistribution(data as QuickDistribution);}
  catch{setQuickError("No quick practice set is available right now. Try again or build a test.");}
  finally{setQuickLoading(false);actionBusy.current=false;}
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
 const days=today?Array.from({length:7},(_,i)=>fromDay(dayNum(today)-6+i)):[];
 const daily=new Map((analytics?.consistency||[]).map(row=>[row.activity_date,Number(row.questions)||0]));
 const questionsToday=analytics?daily.get(today)||0:null;
 const activeDays=analytics?days.filter(day=>(daily.get(day)||0)>0).length:null;
 const recent=recentResults??[];
 const safeNotices=(notices||[]).filter(n=>/^https?:\/\//i.test(n.source_url));
 const goal=profile?.goal==="Both"?"JRF + Assistant Professor":profile?.goal;
 const watermark=profile?.goal==="JRF"||profile?.goal==="Both"?"JRF":profile?.goal==="Assistant Professor"?"NET":"NET";
 const busy=starting||quickLoading||refreshing;
 return <div className={`${theme.theme} ${inter.className} ${s.page}`}>
  <header className={s.header}><div className={s.headerInner}>
   <Brand/><nav className={s.nav} aria-label="Student navigation">{nav.map(({href,label,Icon})=><Link key={href} href={href} aria-current={href==="/dashboard"?"page":undefined}><Icon size={19} aria-hidden="true"/><span>{label}</span></Link>)}</nav>
   <div className={s.headerActions}><details className={s.noticeMenu} ref={notification}><summary aria-label={safeNotices.length?"Official updates, active notices available":"Official updates"}><Bell size={22} aria-hidden="true"/>{safeNotices.length>0&&<span className={s.noticeDot} aria-hidden="true"/>}</summary><div className={s.noticePopover}><h2>Official updates</h2>{safeNotices.length?safeNotices.map(n=><a key={n.id} href={n.source_url} target="_blank" rel="noopener noreferrer">{n.title}<ExternalLink size={15} aria-hidden="true"/></a>):<p className={s.note}>{notices===null?"Notices unavailable.":"No active notices."}</p>}<a href="https://ugcnet.nta.nic.in/" target="_blank" rel="noopener noreferrer">Official NTA website <ExternalLink size={15} aria-hidden="true"/></a></div></details>
   <details ref={account} className={s.account}><summary aria-label="Account menu"><span className={s.avatar}>{initials||"S"}</span><span className={s.accountName}>{first}</span><ChevronDown size={16} aria-hidden="true"/></summary><div className={s.menu}><Link href="/profile"><UserRound size={18}/> My profile</Link><Link href="/mentorship"><GraduationCap size={18}/> Mentorship</Link><Link href="/contact"><LifeBuoy size={18}/> Help & support</Link><button type="button" disabled={signingOut} onClick={()=>void signOut()}><LogOut size={18}/>{signingOut?"Logging out…":"Log out"}</button>{accountError&&<p className={s.inlineError} role="alert">{accountError}</p>}</div></details></div>
  </div></header>
  {loading?<main className={s.loading} role="status"><RefreshCw size={20} className={s.spin} aria-hidden="true"/> Preparing your dashboard…</main>:<main className={s.content}>
   <div className={s.welcome}><div><h1>Hello, {first}!</h1><p>Small steps. Stronger preparation.</p></div><span className={s.date}>{today?dateLabel(today):""}</span></div>
   {error&&<div className={s.error} role="alert">{error}<button className={s.secondary} type="button" disabled={busy||editing||saving} onClick={()=>void load()}>Retry</button></div>}
   <section className={s.signature} aria-labelledby="ambition-heading"><div className={s.signatureArt} aria-hidden="true"><svg viewBox="0 0 420 112" preserveAspectRatio="xMaxYMid slice"><g fill="none" stroke="#b9c8ff" strokeWidth="1">{Array.from({length:17},(_,i)=><ellipse key={i} cx="409" cy="100" rx={30+i*11} ry={60+i*11} transform="rotate(-42 409 100)"/>)}</g></svg><span className={s.watermark}>{watermark}</span></div><div className={s.signatureCopy}><span className={s.signatureLabel}>MY AMBITION</span><div className={s.signatureTitle}><h2 id="ambition-heading">UGC NET</h2>{goal&&<span className={s.goalTag}>{goal==="JRF"?"JRF Target":goal}</span>}</div><p className={s.signatureMeta}>{[profile?.subject,profile?.cycle].filter(Boolean).join(" · ")||"Set your exam goal"}{examDate&&/^\d{4}-\d{2}-\d{2}$/.test(examDate)?" · Exam "+dateLabel(examDate):""}</p></div><Link href="/profile" className={s.signatureEdit}>Edit goal <ExternalLink size={13} aria-hidden="true"/></Link></section>
   {safeNotices.length>0&&<a className={s.officialStrip} href={safeNotices[0].source_url} target="_blank" rel="noopener noreferrer"><Megaphone size={21} aria-hidden="true"/><span className={s.officialCopy}><small>OFFICIAL UPDATE · NTA</small><strong>{safeNotices[0].title}</strong></span><span className={s.officialLink}>View notice <ExternalLink size={14} aria-hidden="true"/></span></a>}
   <section aria-labelledby="prep-heading"><div className={s.sectionHead}><h2 id="prep-heading">Start preparing</h2><Link href="/practice" className={s.link}>All practice <ChevronRight size={16}/></Link></div><div className={s.prepGrid}>
    <div className={s.prepTile}><div className={s.prepTop}><span className={s.prepIcon}><Zap size={23} aria-hidden="true"/></span><ArrowRight size={17} aria-hidden="true"/></div><div><h3>Quick practice</h3><p>Mixed practice sets</p></div><div className={s.quickChoices}><button type="button" disabled={busy} onClick={()=>void startQuick("ten")}><b>10 Qs</b><small>10 min</small></button><button type="button" disabled={busy} onClick={()=>void previewQuick()}><b>20 Qs</b><small>20 min</small></button></div></div>
    {[{href:"/practice/build-test",label:"Build a test",description:"Your topics. Your pace.",action:"Create test",Icon:SlidersHorizontal,tone:"teal"},{href:"/practice#full-length-mocks",label:"Full-length mocks",description:"Experience the exam.",action:"Explore mocks",Icon:ClipboardList,tone:"amber"},{href:"/personal-notebook",label:"Revision notebook",description:"Learn from mistakes.",action:"Open notebook",Icon:NotebookPen,tone:"violet"}].map(({href,label,description,action,Icon,tone})=><Link key={href} href={href} className={s.prepTile} data-tone={tone}><div className={s.prepTop}><span className={s.prepIcon}><Icon size={23} aria-hidden="true"/></span><ArrowRight size={17} aria-hidden="true"/></div><div><h3>{label}</h3><p>{description}</p></div><span className={s.prepAction}>{action} <ArrowRight size={14} aria-hidden="true"/></span></Link>)}
   </div>{quickLoading&&<p className={s.note} role="status">Preparing practice options…</p>}{starting&&<p className={s.note} role="status">Preparing your test…</p>}{quickError&&!distribution&&<p className={s.inlineError} role="alert">{quickError}</p>}</section>
   <section aria-labelledby="recommend-heading"><div className={s.sectionHead}><h2 id="recommend-heading">Recommended for you</h2></div><div className={s.recommendGrid}>
    <div className={s.recommendCard}><span className={s.recommendIcon}><Target size={24} aria-hidden="true"/></span><div className={s.recommendCopy}><small>{weak&&focusPaper?"YOUR FOCUS AREA":"YOUR NEXT STEP"}</small><h3>{weak&&focusPaper?weak.name:hasHistory?"Choose your next topic":"Take your first test"}</h3><p>{weak&&focusPaper?fmt(weak.accuracy)+"% accuracy":"Build a personalised practice set"}</p></div>{weak&&focusPaper?<button className={s.primary} type="button" disabled={busy} onClick={()=>void startFocus(weak,focusPaper)}>Practise <ArrowRight size={15}/></button>:<Link className={s.primary} href="/practice/build-test">Start <ArrowRight size={15}/></Link>}</div>
    <div className={s.recommendCard}><span className={s.recommendIcon} data-tone="violet"><Bookmark size={24} aria-hidden="true"/></span><div className={s.recommendCopy}><small>SMART REVISION</small><h3>{revisionLoading?"Loading revision…":revision&&revision.eligible>0?fmt(revision.eligible)+" questions to revise":"Revise your mistakes"}</h3><p>{revisionLoading?"":revision&&revision.eligible>0?"Unresolved & saved questions":"Review your personal notebook"}</p></div>{!revisionLoading&&revision&&revision.eligible>0?<button className={s.secondary} type="button" disabled={busy} onClick={()=>void startRevision()}>Smart Quiz <ArrowRight size={15}/></button>:<Link className={s.secondary} href="/personal-notebook">Notebook <ArrowRight size={15}/></Link>}</div>
   </div>{actionError&&<p className={s.inlineError} role="alert">{actionError}</p>}{revisionError&&<p className={s.inlineError} role="alert">{revisionError}</p>}</section>
   <section aria-labelledby="progress-heading"><div className={s.sectionHead}><h2 id="progress-heading">Your progress</h2><Link href="/analytics" className={s.link}>View analytics <ChevronRight size={16}/></Link></div><div className={s.summaryPanel}>
    {hasHistory&&overall?<div className={s.metrics}>{[{v:fmt(overall.unique_questions_attempted),l:"Questions practised",Icon:Layers},{v:overall.accuracy==null?"—":fmt(overall.accuracy)+"%",l:"Accuracy",Icon:Target},{v:fmt(overall.completed_tests),l:"Tests completed",Icon:ClipboardCheck}].map(({v,l,Icon})=><div key={l}><Icon className={s.metricIcon} size={19} aria-hidden="true"/><strong>{v}</strong><small>{l}</small></div>)}</div>:<p className={s.note}>{analytics?"Complete your first test to see your progress here.":"Performance information unavailable."}</p>}
    <div className={s.summaryGoal}><div className={s.goalHead}><h3>Today's goal</h3><button type="button" className={s.textButton} disabled={!goals||busy||saving} aria-expanded={editing} onClick={()=>{if(goals)setDraft(goals.questions);setGoalError("");setEditing(v=>!v)}}>{editing?"Close":"Edit"}</button></div><div className={s.goalCount}>{fmt(questionsToday)}{goals&&goals.questions>0?" / "+fmt(goals.questions):""} <small>questions</small></div>{goals&&goals.questions>0&&questionsToday!==null&&<Track value={questionsToday} total={goals.questions} label="Daily question goal"/>}{goals?.questions===0&&<p className={s.note}>Daily goal off.</p>}{analytics&&<div className={s.daysRow}><span>Last 7 days · {activeDays} active</span><div className={s.daysMarks}>{days.map(day=><span key={day} className={s.dayMark} data-active={(daily.get(day)||0)>0} data-today={day===today} role="img" aria-label={dateLabel(day)+": "+(daily.get(day)||0)+" questions"} title={dateLabel(day)+": "+(daily.get(day)||0)+" questions"}>{(daily.get(day)||0)>0?<Check size={13} aria-hidden="true"/>:<Minus size={12} aria-hidden="true"/>}</span>)}</div></div>}
    {editing&&<form className={s.goalEdit} onSubmit={saveGoal}><label>Questions per day<input type="number" min={0} max={1000} step={1} required value={Number.isNaN(draft)?"":draft} onChange={e=>setDraft(e.target.valueAsNumber)}/></label><p>Use 0 to switch off the goal.</p>{goalError&&<p className={s.inlineError} role="alert">{goalError}</p>}<button className={s.primary} type="submit" disabled={saving}>{saving?"Saving…":"Save goal"}</button></form>}</div>
   </div></section>
   <section aria-labelledby="results-heading"><div className={s.sectionHead}><h2 id="results-heading">Recent results</h2><Link href="/analytics" className={s.link}>View analytics <ChevronRight size={16}/></Link></div><div className={`${s.panel} ${s.resultsPanel}`}>{recent.length?recent.map(a=><Link className={s.resultRow} key={a.id} href={"/practice/result?"+new URLSearchParams({attempt:a.id}).toString()}><ClipboardCheck size={20} aria-hidden="true"/><span><strong>{a.title}</strong><small>{a.submitted_at?dateLabel(istDate(a.submitted_at)):"Completed"}</small></span><b>{a.score!=null&&a.max_score!=null?fmt(a.score)+"/"+fmt(a.max_score):"View"}</b><ChevronRight size={16} aria-hidden="true"/></Link>):<p className={s.note}>{recentResults===null?"Results unavailable.":"Complete a test to review your results here."}</p>}</div></section>
   <footer className={s.footer}><span>Mock Buddy · Practice. Improve. Achieve.</span><button className={s.textButton} type="button" disabled={busy||saving||editing} onClick={()=>void load()}><RefreshCw size={15} className={refreshing?s.spin:undefined}/>{refreshing?"Refreshing…":"Refresh dashboard"}</button></footer>
   <dialog ref={quickDialog} className={s.quickDialog} aria-labelledby="quick-dialog-title" onCancel={e=>{if(starting)e.preventDefault()}} onClose={()=>setDistribution(null)}><div className={s.dialogHead}><h2 id="quick-dialog-title">20-question practice</h2><button type="button" className={s.dialogClose} disabled={starting} aria-label="Close practice preview" onClick={()=>quickDialog.current?.close()}><X size={20}/></button></div>{distribution&&<><p className={s.note}>Sample distribution from the eligible bank ({fmt(distribution.selected)} questions). The actual random set may differ.</p><div className={s.dialogGroups}>{[{title:"Papers",items:distribution.papers},{title:"Units",items:distribution.units},{title:"Sources",items:distribution.sources}].map(({title,items})=>Array.isArray(items)&&items.length>0?<div key={title}><h3>{title}</h3>{items.map((item,i)=><div key={i}><span>{item.name}</span><b>{item.count}</b></div>)}</div>:null)}</div>{quickError&&<p className={s.inlineError} role="alert">{quickError}</p>}<button className={s.primary} type="button" disabled={busy} onClick={()=>void startQuick("twenty")}>{starting?"Preparing test…":"Start practice"} <ArrowRight size={17}/></button></>}</dialog>
  </main>}
 </div>;
}
