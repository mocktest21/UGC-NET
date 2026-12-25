"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Inter } from "next/font/google";
import { Activity, ArrowRight, Bell, BookOpen, CalendarDays, ChevronDown, ChevronRight, ClipboardCheck, ExternalLink, Flame, GraduationCap, House, LogOut, NotebookPen, Radio, RefreshCw, SlidersHorizontal, Target, UserRound } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import theme from "@/app/styles/design-system.module.css";
import s from "./dashboard-redesign.module.css";

const inter=Inter({subsets:["latin"],display:"swap"});
type Preferences={category:string|null;is_pwd:boolean;qualification_goal:string|null;target_exam_cycle:string|null;subject_name:string|null};
type Unit={id:string;name:string;paper_name:string;attempted:number;incorrect:number;accuracy:number|null};
type HomeData={overall?:{completed_tests?:number;unique_questions_attempted?:number;answered_responses?:number;accuracy?:number|null;incorrect_answers?:number};units?:Unit[]};
type Readiness={full_length_mock_count?:number;attempts?:{score:number|null;max_score:number|null;submitted_at?:string|null}[]};
type Notice={id:number;title:string;source_url:string;new_until:string|null};
type Goals={mocks:number;questions:number};
type DailyActivity={streak:number;mocks:number;questions:number};
const defaultGoals={mocks:1,questions:50};
const nav=[{href:"/dashboard",label:"Home",Icon:House},{href:"/practice",label:"Practice",Icon:BookOpen},{href:"/analytics",label:"Analytics",Icon:Activity},{href:"/personal-notebook",label:"Notebook",Icon:NotebookPen},{href:"/live-test",label:"Live tests",Icon:Radio}];
const shortcuts=[{href:"/practice/build-test",label:"Build a test",description:"Choose topics and time",Icon:SlidersHorizontal},{href:"/practice",label:"Practice centre",description:"Quick sets & smart quiz",Icon:BookOpen},{href:"/personal-notebook",label:"Personal notebook",description:"Review saved questions",Icon:NotebookPen},{href:"/live-test",label:"Live tests",description:"See published tests",Icon:Radio}];
const fmt=(n:number|null|undefined)=>n===null||n===undefined||!Number.isFinite(Number(n))?"—":Number(n).toLocaleString("en-IN",{maximumFractionDigits:1});
const dateFormat=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"});
const istDate=(value:Date|string)=>{const parts=dateFormat.formatToParts(typeof value==="string"?new Date(value):value);return ["year","month","day"].map(type=>parts.find(p=>p.type===type)?.value||"").join("-");};
const dayNumber=(key:string)=>Date.parse(key+"T00:00:00Z")/86400000;
const dateLabel=(key:string)=>new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(key+"T00:00:00Z"));
const bounded=(n:number,max:number)=>Math.min(max,Math.max(0,Math.floor(Number.isFinite(n)?n:0)));

function GoalRow({label,value,target}:{label:string;value:number|null;target:number|null}){
 const percent=value!==null&&target!==null&&target>0?Math.min(100,value/target*100):0;
 return <div className={s.goalRow}><div className={s.goalLabel}><span>{label}</span><b>{value===null||target===null?"—":target===0?"Not set":fmt(value)+" / "+fmt(target)}</b></div>{target!==null&&target>0&&value!==null&&<div className={s.track} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(value,target)} aria-valuetext={value+" of "+target}><span data-done={value>=target} style={{width:percent+"%"}}/></div>}</div>;
}

export default function HomePage(){
 const router=useRouter();
 const [name,setName]=useState("Student");
 const [preferences,setPreferences]=useState<Preferences|null>(null);
 const [data,setData]=useState<HomeData|null>(null);
 const [readiness,setReadiness]=useState<Readiness|null>(null);
 const [examDate,setExamDate]=useState<string|null>(null);
 const [scheduleUnavailable,setScheduleUnavailable]=useState(false);
 const [dailyTargets,setDailyTargets]=useState<Goals|null>(null);
 const [draft,setDraft]=useState<Goals>(defaultGoals);
 const [activity,setActivity]=useState<DailyActivity|null>(null);
 const [notices,setNotices]=useState<Notice[]|null>(null);
 const [loading,setLoading]=useState(true);
 const [refreshing,setRefreshing]=useState(false);
 const [error,setError]=useState("");
 const [goalError,setGoalError]=useState("");
 const [editor,setEditor]=useState(false);
 const [saving,setSaving]=useState(false);
 const [signingOut,setSigningOut]=useState(false);
 const [accountError,setAccountError]=useState("");
 const busy=useRef(false);
 const saveBusy=useRef(false);
 const accountRef=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{function close(e:PointerEvent){if(e.target instanceof Node&&!accountRef.current?.contains(e.target))accountRef.current?.removeAttribute("open");}function escape(e:KeyboardEvent){if(e.key==="Escape"&&accountRef.current?.open){accountRef.current.open=false;accountRef.current.querySelector("summary")?.focus();}}document.addEventListener("pointerdown",close);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",close);document.removeEventListener("keydown",escape);};},[]);

 async function loadHome(initial=false){
  if(busy.current)return;busy.current=true;
  if(initial)setLoading(true);else setRefreshing(true);setError("");
  try{
   const db=createSupabaseBrowserClient();
   const {data:auth,error:authError}=await db.auth.getUser();
   if(authError||!auth.user){router.replace("/login");return;}
   const user=auth.user;const meta=user.user_metadata||{};
   setName(String(meta.full_name||meta.name||user.email?.split("@")[0]||"Student").trim()||"Student");
   if(meta.onboarding_completed!==true){router.replace("/onboarding");return;}
   const [pref,analytics,ready,targets,updates]=await Promise.all([
    db.from("student_exam_preferences").select("selected_subject_id,category,is_pwd,qualification_goal,target_exam_cycle,subjects(name)").eq("student_id",user.id).limit(1).maybeSingle(),
    db.rpc("student_get_dashboard_analytics",{p_from:null,p_to:null}),
    db.rpc("student_get_readiness_metrics"),
    db.from("student_daily_targets").select("daily_mock_target,daily_question_target").eq("student_id",user.id).maybeSingle(),
    db.from("nta_ugcnet_notices").select("id,title,source_url,first_seen_at,new_until").eq("is_active",true).order("source_order",{ascending:true}).limit(6)
   ]);
   const p=pref.data as any;
   setPreferences(pref.error||!p?null:{category:p.category,is_pwd:Boolean(p.is_pwd),qualification_goal:p.qualification_goal,target_exam_cycle:p.target_exam_cycle,subject_name:Array.isArray(p.subjects)?p.subjects[0]?.name??null:p.subjects?.name??null});
   setData(analytics.error?null:(analytics.data||{}) as HomeData);
   setReadiness(ready.error?null:(ready.data||{}) as Readiness);
   setNotices(updates.error?null:(updates.data||[]) as Notice[]);
   const loaded=targets.error?null:{mocks:Number(targets.data?.daily_mock_target??defaultGoals.mocks),questions:Number(targets.data?.daily_question_target??defaultGoals.questions)};
   setDailyTargets(loaded);if(loaded)setDraft(loaded);
   if(pref.error||analytics.error||ready.error||targets.error||updates.error)setError("Some information could not be loaded. Refresh to try again.");
   setScheduleUnavailable(Boolean(pref.error));setExamDate(null);
   if(!pref.error&&p?.selected_subject_id&&p?.target_exam_cycle){
    const schedule=await db.from("subject_exam_schedules").select("exam_date").eq("exam_cycle",p.target_exam_cycle).eq("subject_id",p.selected_subject_id).maybeSingle();
    setScheduleUnavailable(Boolean(schedule.error));if(!schedule.error)setExamDate(schedule.data?.exam_date||null);
   }
   // Preserve the existing unique-question daily activity definition. Do not show
   // incomplete or failed queries as a zero. The scan remains bounded to 120 days.
   try{
    const since=new Date(Date.now()-120*86400000).toISOString();
    const attempts=await db.from("test_attempts").select("id,started_at",{count:"exact"}).eq("student_id",user.id).gte("started_at",since).limit(1000);
    if(attempts.error||attempts.count===null||attempts.count!==(attempts.data||[]).length)throw new Error("Activity unavailable");
    const ids=(attempts.data||[]).map(a=>a.id);
    let rows:any[]=[];
    if(ids.length){
     const responses=await db.from("student_responses").select("attempt_id,test_question_id,first_seen_at,last_saved_at,response",{count:"exact"}).in("attempt_id",ids).limit(10000);
     if(responses.error||responses.count===null||responses.count!==(responses.data||[]).length)throw new Error("Activity unavailable");
     rows=responses.data||[];
    }
    const today=istDate(new Date());const activeDays=new Set<string>();const todayIds=new Set<string>();
    rows.forEach(row=>{
     const answered=row.response!==null&&row.response!==undefined&&row.response!==""&&(typeof row.response!=="object"||Object.keys(row.response).length>0);
     const timestamp=row.last_saved_at||row.first_seen_at;
     if(!answered||!timestamp)return;
     const key=istDate(timestamp);activeDays.add(key);
     if(key===today&&row.test_question_id)todayIds.add(row.test_question_id);
    });
    let unique=0;
    if(todayIds.size){
     const ids=[...todayIds];const canonical=new Set<string>();
     for(let i=0;i<ids.length;i+=150){
      const mapped=await db.from("test_questions").select("id,question_id").in("id",ids.slice(i,i+150));
      if(mapped.error||mapped.data?.length!==ids.slice(i,i+150).length)throw new Error("Activity unavailable");
      (mapped.data||[]).forEach(row=>canonical.add(row.question_id||row.id));
     }
     unique=canonical.size;
    }
    let streak=0;let cursor=dayNumber(today)-(activeDays.has(today)?0:1);
    for(let i=0;i<120;i++,cursor--){if(!activeDays.has(new Date(cursor*86400000).toISOString().slice(0,10)))break;streak++;}
    if(ready.error)throw new Error("Activity unavailable");
    const todayMocks=((ready.data as Readiness|null)?.attempts||[]).filter(a=>a.submitted_at&&istDate(a.submitted_at)===today).length;
    setActivity({streak,mocks:todayMocks,questions:unique});
   }catch{setActivity(null);}
  }catch{setError("Your dashboard could not be loaded. Please try again.");}
  finally{busy.current=false;setLoading(false);setRefreshing(false);}
 }
 useEffect(()=>{void loadHome(true);},[]);
 async function saveGoals(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(saveBusy.current)return;saveBusy.current=true;setSaving(true);setGoalError("");
  try{
   const db=createSupabaseBrowserClient();const {data:{user},error:authError}=await db.auth.getUser();
   if(authError||!user)throw new Error("Please log in again.");
   const next={mocks:bounded(draft.mocks,10),questions:bounded(draft.questions,1000)};
   const {error}=await db.from("student_daily_targets").upsert({student_id:user.id,daily_mock_target:next.mocks,daily_question_target:next.questions,updated_at:new Date().toISOString()},{onConflict:"student_id"});
   if(error)throw error;setDailyTargets(next);setDraft(next);setEditor(false);
  }catch{setGoalError("Your goals could not be saved. Please try again.");}
  finally{saveBusy.current=false;setSaving(false);}
 }
 async function signOut(){
  if(signingOut)return;setSigningOut(true);setAccountError("");
  try{const {error}=await createSupabaseBrowserClient().auth.signOut();if(error)throw error;window.location.assign("/login");}catch{setAccountError("Could not log out. Try again.");setSigningOut(false);}
 }
 const first=name.split(/\s+/)[0]||"Student";
 const initials=name.split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase();
 const overall=data?.overall;
 const hasAttempts=Number(overall?.answered_responses??overall?.unique_questions_attempted??0)>0;
 const weak=(data?.units||[]).filter(u=>Number(u.attempted)>=5&&Number(u.incorrect)>0&&u.accuracy!==null&&Number.isFinite(Number(u.accuracy))).sort((a,b)=>Number(a.accuracy)-Number(b.accuracy))[0];
 const focus=weak?{title:"Review "+weak.name,description:fmt(weak.accuracy)+"% accuracy across "+fmt(weak.attempted)+" answered questions in this unit. Revisit the questions you found challenging.",href:"/analytics",label:"Review performance"}:hasAttempts?{title:"Keep your practice moving",description:"Build a test around a topic you want to improve, or revisit your previous answers.",href:"/practice",label:"Start practice"}:{title:data?"Start with one focused test":"Make today count",description:data?"Choose a short practice set to begin building your performance history.":"Explore your practice options while your performance information is unavailable.",href:"/practice",label:"Start practice"};
 const days=examDate&&/^\d{4}-\d{2}-\d{2}$/.test(examDate)?dayNumber(examDate)-dayNumber(istDate(new Date())):null;
 const count=readiness?.full_length_mock_count;
 const scored=(readiness?.attempts||[]).filter(a=>a.score!==null&&Number(a.max_score)>0);
 const profileComplete=Boolean(preferences?.category&&preferences?.qualification_goal&&preferences?.target_exam_cycle&&preferences?.subject_name);
 const safeNotices=(notices||[]).filter(n=>/^https?:\/\//i.test(n.source_url));
 function noticeList(items:Notice[]){return <ul className={s.noticeList}>{items.map(n=><li key={n.id}><a href={n.source_url} target="_blank" rel="noopener noreferrer"><span>{n.new_until&&Date.now()<new Date(n.new_until).getTime()&&<small className={s.noticeLabel}>New notice</small>}{n.title}</span><ExternalLink size={16} aria-hidden="true"/></a></li>)}</ul>;}
 return <div className={`${theme.theme} ${inter.className} ${s.page}`}>
  <header className={s.header}><div className={s.headerInner}>
   <Link href="/dashboard" className={s.brand}><span className={s.mark} aria-hidden="true">M</span>Mock Buddy</Link>
   <nav className={s.nav} aria-label="Student navigation">{nav.map(({href,label,Icon})=><Link key={href} href={href} aria-current={href==="/dashboard"?"page":undefined}><Icon size={17} aria-hidden="true"/>{label}</Link>)}</nav>
   <details className={s.account} ref={accountRef}><summary aria-label="Account menu"><span className={s.avatar}>{initials||"S"}</span><span className={s.accountName}>{first}</span><ChevronDown size={16} aria-hidden="true"/></summary><div className={s.accountMenu}><Link href="/profile"><UserRound size={17}/>My profile</Link><Link href="/mentorship"><GraduationCap size={17}/>Mentorship</Link><button type="button" onClick={()=>void signOut()} disabled={signingOut}><LogOut size={17}/>{signingOut?"Logging out…":"Log out"}</button>{accountError&&<p className={s.inlineError} role="alert">{accountError}</p>}</div></details>
  </div></header>
  {loading?<main className={s.loading} role="status"><RefreshCw className={s.spin} size={22} aria-hidden="true"/> Loading your dashboard…</main>:<main className={s.content}>
   <section className={s.welcome}><div><h1>Welcome back, {first}.</h1><p>One focused session can make today count.</p><div className={s.profileMeta}><GraduationCap size={17} aria-hidden="true"/><span>UGC NET{preferences?.subject_name?" · "+preferences.subject_name:""}{preferences?.qualification_goal?" · "+preferences.qualification_goal:""}</span><Link href="/profile">Edit profile</Link></div></div><button type="button" className={s.refresh} disabled={refreshing||saving||editor} onClick={()=>void loadHome()} aria-label="Refresh dashboard"><RefreshCw size={17} className={refreshing?s.spin:undefined} aria-hidden="true"/><span>{refreshing?"Refreshing…":"Refresh"}</span></button></section>
   {error&&<div className={s.error} role="alert">{error}<button type="button" className={s.secondary} disabled={refreshing||saving||editor} onClick={()=>void loadHome()}>Retry</button></div>}
   <section className={s.top} aria-label="Your next action and daily goals">
    <article className={`${s.card} ${s.focus}`}><div><span className={s.kicker}><Target size={17} aria-hidden="true"/> YOUR NEXT STEP</span><h2>{focus.title}</h2><p>{focus.description}</p></div><div className={s.focusFoot}><Link className={s.primary} href={focus.href}>{focus.label}<ArrowRight size={17} aria-hidden="true"/></Link>{weak&&<Link className={s.textLink} href="/practice">Practice centre</Link>}</div></article>
    <article className={s.card}><div className={s.cardHeader}><h2>Today's goals</h2><button type="button" className={s.secondary} disabled={saving||refreshing||dailyTargets===null} onClick={()=>{if(dailyTargets)setDraft(dailyTargets);setGoalError("");setEditor(v=>!v);}} aria-expanded={editor}>{editor?"Close":"Edit goals"}</button></div><div className={s.goalRows}><GoalRow label="Practice questions" value={activity?.questions??null} target={dailyTargets?.questions??null}/><GoalRow label="Full-length mocks" value={activity?.mocks??null} target={dailyTargets?.mocks??null}/></div><div className={s.streak}><Flame size={19} aria-hidden="true"/>{activity? <span><b>{activity.streak}{activity.streak>=120?"+":""}</b> day practice streak</span>:<span>Activity information unavailable</span>}</div>{editor&&<form className={s.goalEditor} onSubmit={saveGoals}><div className={s.editorFields}><label>Questions per day<input type="number" min={0} max={1000} step={1} value={Number.isNaN(draft.questions)?"":draft.questions} required onChange={e=>setDraft(v=>({...v,questions:e.target.valueAsNumber}))}/></label><label>Mocks per day<input type="number" min={0} max={10} step={1} value={Number.isNaN(draft.mocks)?"":draft.mocks} required onChange={e=>setDraft(v=>({...v,mocks:e.target.valueAsNumber}))}/></label></div><p>Set a realistic goal for your routine. Use 0 to turn a goal off.</p>{goalError&&<p role="alert" className={s.inlineError}>{goalError}</p>}<div className={s.editorButtons}><button type="submit" className={s.primary} disabled={saving}>{saving?"Saving…":"Save goals"}</button><button type="button" className={s.secondary} disabled={saving} onClick={()=>setEditor(false)}>Cancel</button></div></form>}</article>
   </section>
   <section aria-labelledby="progress-heading"><div className={s.sectionHeader}><h2 id="progress-heading">Your progress</h2><Link className={s.textLink} href="/analytics">View analytics <ChevronRight size={17}/></Link></div><div className={s.stats}>
    {[{label:"Unique questions attempted",value:fmt(overall?.unique_questions_attempted),Icon:BookOpen},{label:"Overall accuracy",value:overall?.accuracy==null?"—":fmt(overall.accuracy)+"%",Icon:Target},{label:"Completed tests",value:fmt(overall?.completed_tests),Icon:ClipboardCheck}].map(({label,value,Icon})=><article key={label} className={s.stat}><Icon size={20} aria-hidden="true"/><strong>{value}</strong><span>{label}</span></article>)}
   </div>{data&&!hasAttempts&&<p style={{fontSize:14,color:"#475569",margin:"10px 0 0"}}>Your results will appear here as you practise.</p>}</section>
   <section aria-labelledby="tools-heading"><div className={s.sectionHeader}><h2 id="tools-heading">Quick access</h2></div><div className={s.quick}>{shortcuts.map(({href,label,description,Icon})=><Link key={href} href={href}><span className={s.quickIcon}><Icon size={21} aria-hidden="true"/></span><span className={s.quickText}><strong>{label}</strong><small>{description}</small></span><ChevronRight className={s.quickArrow} size={17} aria-hidden="true"/></Link>)}</div></section>
   <section className={s.lower} aria-label="Exam information and notices">
    <article className={s.card}><div className={s.cardHeader}><h2>Your exam</h2><CalendarDays size={21} aria-hidden="true"/></div><div className={s.examDate}><strong>{days===null?(preferences?.target_exam_cycle||"Not set"):days>0?days:days===0?"Today":"Date passed"}</strong>{days!==null&&days>0&&<span>days to go</span>}</div><p>{scheduleUnavailable?"Exam schedule is temporarily unavailable.":examDate&&days!==null?dateLabel(examDate)+" · "+(preferences?.subject_name||"Paper 2"):"Exact exam date not available. Countdown begins when the subject schedule is recorded."}</p><Link className={s.textLink} href="/profile">Manage exam preferences <ChevronRight size={16}/></Link><div className={s.readiness}><h3>Full-length mock baseline</h3>{readiness&&count!==undefined?<><GoalRow label="Scored eligible mocks (baseline)" value={scored.length} target={5}/><p>{fmt(count)} eligible full-length mocks recorded. {profileComplete&&scored.length>=5?"Baseline collected; matching cutoff benchmark still pending.":"Five scored mocks help establish a baseline. This is not a qualification prediction."}</p></>:<p>Baseline information unavailable.</p>}</div></article>
    <article className={s.card}><div className={s.cardHeader}><h2>Official exam updates</h2><Bell size={21} aria-hidden="true"/></div>{safeNotices.length? <>{noticeList(safeNotices.slice(0,3))}{safeNotices.length>3&&<details className={s.moreNotices}><summary>More notices <ChevronDown size={16}/></summary>{noticeList(safeNotices.slice(3))}</details>}</>:<p>{notices===null?"Notices could not be loaded.":"No notices loaded yet."} You can check the NTA website directly.</p>}<a className={s.textLink} href="https://ugcnet.nta.nic.in/" target="_blank" rel="noopener noreferrer">Official UGC NET website <ExternalLink size={15}/></a></article>
   </section>
   <footer className={s.footer}><span>Practice. Improve. Achieve.</span><div><Link href="/about">About</Link><Link href="/contact">Support</Link><Link href="/privacy">Privacy</Link></div></footer>
  </main>}
 </div>;
}
