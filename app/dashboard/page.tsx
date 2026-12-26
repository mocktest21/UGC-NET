"use client";

import Link from "next/link";
import { Inter, Manrope } from "next/font/google";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Activity, ArrowRight, Bell, BookOpen, Bookmark, Check, ChevronDown, ChevronRight, ClipboardCheck, ClipboardList, Compass, ExternalLink, GraduationCap, House, LifeBuoy, LogOut, Megaphone, Minus, NotebookPen, Radio, RefreshCw, SlidersHorizontal, Target, TrendingUp, UserRound, X, Zap } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import theme from "@/app/styles/design-system.module.css";
import s from "./dashboard-home.module.css";

const inter=Inter({subsets:["latin"],display:"swap"});
const manrope=Manrope({subsets:["latin"],display:"swap",variable:"--mb-mobile-font"});
type Overall={completed_tests:number;unique_questions_attempted:number;answered_responses:number;accuracy:number|null};
type Unit={id:string;name:string;paper_name:string;attempted:number;incorrect:number;accuracy:number|null};
type Attempt={id:string;title:string;started_at:string;submitted_at:string|null;score:number|null;max_score:number|null;correct_count?:number|null;incorrect_count?:number|null};
type Analytics={overall:Overall;papers:{paper_code:string;paper_name:string;subject_name:string}[];units:Unit[];consistency:{activity_date:string;questions:number}[];attempts:Attempt[]};
type QuickDistribution={selected:number;papers?:{name:string;count:number}[];units?:{name:string;count:number}[];sources?:{name:string;count:number}[]};
type CoverageUnit={id:string;name:string;total_questions:number;attempted_questions:number};
type Coverage={papers:{paper_code:string;paper_name:string;units:CoverageUnit[]}[]};
type LiveNotice={id:string;title:string;starts_at:string;ends_at:string;question_count:number};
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
 const [upcoming,setUpcoming]=useState<LiveNotice|null>(null);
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
   const {data:exam,error:examError}=await db.from("exams").select("id").eq("code","UGC_NET").maybeSingle();
   const [pref,stats,targets,news,results,bank,live]=await Promise.all([
    db.from("student_exam_preferences").select("selected_subject_id,qualification_goal,target_exam_cycle,subjects(name)").eq("student_id",user.id).eq("exam_id",exam?.id||"").maybeSingle(),
    db.rpc("student_get_analytics_v2",{p_from:null,p_to:null}),
    db.from("student_daily_targets").select("daily_mock_target,daily_question_target").eq("student_id",user.id).maybeSingle(),
    db.from("nta_ugcnet_notices").select("id,title,source_url").eq("is_active",true).order("source_order",{ascending:true}).limit(6),
    db.from("test_attempts").select("id,started_at,submitted_at,score,max_score,tests(title)").eq("student_id",user.id).in("status",["submitted","auto_submitted"]).not("submitted_at","is",null).order("submitted_at",{ascending:false}).limit(3),
    db.rpc("student_get_syllabus_tracker"),
    exam?.id?db.from("tests").select("id,title,starts_at,ends_at").eq("exam_id",exam.id).eq("mode","live").eq("status","published").gt("starts_at",new Date().toISOString()).order("starts_at",{ascending:true}).limit(10):Promise.resolve({data:[],error:null})
   ]);
   const b=bank.data as Coverage|null;
   setCoverage(!bank.error&&Array.isArray(b?.papers)?b:null);
   setUpcoming(null);
   const candidates=(live.error?[]:live.data||[]).filter(t=>t.starts_at&&t.ends_at&&Date.parse(t.ends_at)>Date.parse(t.starts_at)&&Date.parse(t.starts_at)>Date.now());
   if(candidates.length){
    const {data:counts,error:countError}=await db.rpc("student_get_live_test_question_counts",{p_test_ids:candidates.map(t=>t.id)});
    if(!countError){const match=candidates.find(t=>(counts||[]).some((row:any)=>row.test_id===t.id&&Number(row.question_count)>0));if(match){const count=(counts||[]).find((row:any)=>row.test_id===match.id);setUpcoming({...match,question_count:Number(count.question_count)});}}
   }
   setRecentResults(results.error?null:(results.data||[]).map((row:any)=>({id:row.id,title:(Array.isArray(row.tests)?row.tests[0]?.title:row.tests?.title)||"Completed test",started_at:row.started_at,submitted_at:row.submitted_at,score:row.score,max_score:row.max_score})));
   const p=pref.data as any;
   const meta=user.user_metadata||{};
   const validGoal=(value:unknown)=>{if(typeof value!=="string")return null;const normalized=value.trim().toLowerCase();return ["JRF","Assistant Professor","Both"].find(item=>item.toLowerCase()===normalized)||null;};
   setProfile({subject:!pref.error&&p?(Array.isArray(p.subjects)?p.subjects[0]?.name??null:p.subjects?.name??null):null,goal:validGoal(p?.qualification_goal)||validGoal(meta.qualification_goal),cycle:p?.target_exam_cycle||(typeof meta.target_attempt==="string"?meta.target_attempt:null)});
   const a=stats.data as Analytics|null;
   setAnalytics(!stats.error&&a?.overall&&Array.isArray(a.consistency)?{...a,attempts:Array.isArray(a.attempts)?a.attempts:[]}:null);
   const g=targets.error?null:{questions:Number(targets.data?.daily_question_target??50),mocks:Number(targets.data?.daily_mock_target??1)};
   setGoals(g);if(g)setDraft(g.questions);
   setNotices(news.error?null:(news.data||[]) as Notice[]);
   if(examError||pref.error||stats.error||targets.error||news.error)setError("Some information is unavailable. You can still practise or refresh your desk.");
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
 async function startFocus(unit:Pick<Unit,"id">,paperCode:string){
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
 const dailyPercent=goals&&goals.questions>0&&questionsToday!==null?percent(questionsToday,goals.questions):null;
 const safeNotices=(notices||[]).filter(n=>/^https?:\/\//i.test(n.source_url));
 const goal=profile?.goal==="Both"?"JRF":profile?.goal;
 const countdown=examDate&&today&&/^\d{4}-\d{2}-\d{2}$/.test(examDate)?dayNum(examDate)-dayNum(today):null;
 const showCountdown=countdown!==null&&Number.isFinite(countdown)&&countdown>=0;
 const unexplored=(coverage?.papers||[]).flatMap(p=>(Array.isArray(p.units)?p.units:[]).filter(u=>Number(u.total_questions)>0&&u.attempted_questions!==null&&Number(u.attempted_questions)===0).map(u=>({...u,paperCode:p.paper_code}))).find(u=>u.id!==weak?.id);
 function weekAccuracy(offset:number){
  if(!analytics||!today)return null;
  const end=dayNum(today)-offset,start=end-6;let correct=0,incorrect=0;
  for(const a of analytics.attempts){const date=a.submitted_at||a.started_at;if(!date||a.correct_count==null||a.incorrect_count==null)continue;const day=dayNum(istDate(date));if(day>=start&&day<=end){correct+=Number(a.correct_count);incorrect+=Number(a.incorrect_count);}}
  return correct+incorrect>=20&&Number.isFinite(correct+incorrect)?100*correct/(correct+incorrect):null;
 }
 const currentAccuracy=weekAccuracy(0),previousAccuracy=weekAccuracy(7);
 const delta=currentAccuracy!==null&&previousAccuracy!==null?Math.round((currentAccuracy-previousAccuracy)*10)/10:null;
 const upcomingLabel=upcoming?new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"}).format(new Date(upcoming.starts_at)):null;
 const busy=starting||quickLoading||refreshing;
 return <div className={`${theme.theme} ${inter.className} ${manrope.variable} ${s.page} ${s.mobilePremiumPage}`}>
  <header className={s.header} data-loading={loading}><div className={s.headerInner}>
   <Brand/><nav className={s.nav} aria-label="Student navigation">{nav.map(({href,label,Icon})=><Link key={href} href={href} aria-current={href==="/dashboard"?"page":undefined}><Icon size={19} aria-hidden="true"/><span>{label}</span></Link>)}</nav>
   <div className={s.headerActions}><details className={s.noticeMenu} ref={notification}><summary aria-label={safeNotices.length?"Official updates, active notices available":"Official updates"}><Bell size={22} aria-hidden="true"/>{safeNotices.length>0&&<span className={s.noticeDot} aria-hidden="true"/>}</summary><div className={s.noticePopover}><h2>Official updates</h2>{safeNotices.length?safeNotices.map(n=><a key={n.id} href={n.source_url} target="_blank" rel="noopener noreferrer">{n.title}<ExternalLink size={15} aria-hidden="true"/></a>):<p className={s.note}>{notices===null?"Notices unavailable.":"No active notices."}</p>}<a href="https://ugcnet.nta.nic.in/" target="_blank" rel="noopener noreferrer">Official NTA website <ExternalLink size={15} aria-hidden="true"/></a></div></details>
   <details ref={account} className={s.account}><summary aria-label="Account menu"><span className={s.avatar}>{initials||"S"}</span><span className={s.accountName}>{first}</span><ChevronDown size={16} aria-hidden="true"/></summary><div className={s.menu}><Link href="/profile"><UserRound size={18}/> My profile</Link><Link href="/mentorship"><GraduationCap size={18}/> Mentorship</Link><Link href="/contact"><LifeBuoy size={18}/> Help & support</Link><button type="button" disabled={signingOut} onClick={()=>void signOut()}><LogOut size={18}/>{signingOut?"Logging out…":"Log out"}</button>{accountError&&<p className={s.inlineError} role="alert">{accountError}</p>}</div></details></div>
  </div>
   {!loading&&<div className={s.mobileHero}>
    <h1>Hello, {first}</h1><p>Ready for today's practice?</p>
    <Link href="/profile" className={s.mobileExam} aria-label="View or edit your exam and goal">
     <div className={s.mobileExamCopy}><small>My exam</small><strong>UGC NET <span><ChevronDown size={15} aria-hidden="true"/></span></strong><span className={s.mobileExamMeta}>{[profile?.subject,profile?.cycle].filter(Boolean).join(" · ")||"Set your exam goal"}</span>
      {(profile?.goal||showCountdown)&&<span className={s.mobileExamExtra}>{[profile?.goal==="Both"?"JRF & Assistant Professor":profile?.goal,showCountdown?(countdown===0?"Exam today":countdown+" days to go"):null].filter(Boolean).join(" · ")}</span>}
     </div><span className={s.mobileExamIcon}><GraduationCap size={26} aria-hidden="true"/></span>
    </Link>
   </div>}
  </header>
  {loading?<main className={s.loading} role="status"><RefreshCw size={20} className={s.spin} aria-hidden="true"/> Preparing your dashboard…</main>:<main className={s.content}>
   <div className={s.mobileHome}>
    <section className={`${s.mobileCard} ${s.mobileGoal}`} aria-labelledby="mobile-goal-heading">
     <div className={s.mobileGoalRow}>
      <div className={s.mobileRing} role="img" aria-label={goals&&goals.questions>0&&questionsToday!==null?questionsToday+" of "+goals.questions+" questions today":"Questions today: "+fmt(questionsToday)}>
       <svg viewBox="0 0 92 92" aria-hidden="true"><circle cx="46" cy="46" r="39" fill="none" stroke="#e6e8f8" strokeWidth="10"/>{dailyPercent!==null&&dailyPercent>0&&<circle cx="46" cy="46" r="39" fill="none" stroke={dailyPercent>=100?"#15803d":"#3538cd"} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${dailyPercent/100*245.044} 245.044`} transform="rotate(-90 46 46)"/>}</svg>
       <span className={s.mobileRingText}><strong>{fmt(questionsToday)}</strong><small>{goals&&goals.questions>0?"of "+fmt(goals.questions):"today"}</small></span>
      </div>
      <div className={s.mobileGoalInfo}><div className={s.mobileGoalTitle}><h2 id="mobile-goal-heading">Today's goal</h2><button type="button" disabled={!goals||busy||saving} aria-expanded={editing} onClick={()=>{if(goals)setDraft(goals.questions);setGoalError("");setEditing(v=>!v)}}>{editing?"Close":"Edit"}</button></div>
       <span className={s.mobileSub}>{!goals||questionsToday===null?"Progress unavailable":goals.questions===0?"Daily goal off":questionsToday>=goals.questions?"Goal completed":fmt(goals.questions-questionsToday)+" questions to go"}</span>
       <div className={s.mobileStats}><div><strong>{!hasHistory||!overall||Number(overall.answered_responses)<=0||overall.accuracy==null?"—":fmt(overall.accuracy)+"%"}</strong><small>Accuracy</small></div><div><strong>{fmt(overall?.completed_tests)}</strong><small>Tests</small></div></div>
      </div>
     </div>
     {editing&&<form className={s.goalEdit} onSubmit={saveGoal}><label>Questions per day<input type="number" min={0} max={1000} step={1} required value={Number.isNaN(draft)?"":draft} onChange={e=>setDraft(e.target.valueAsNumber)}/></label><p>Use 0 to switch off the goal.</p>{goalError&&<p className={s.inlineError} role="alert">{goalError}</p>}<button className={s.primary} type="submit" disabled={saving}>{saving?"Saving…":"Save goal"}</button></form>}
     <div className={s.mobileQuick}><button type="button" disabled={busy} onClick={()=>void startQuick("ten")}>10 Qs · 10 min</button><button type="button" disabled={busy} onClick={()=>void previewQuick()}>20 Qs · 20 min</button></div>
     {quickLoading&&<p className={s.note} role="status">Preparing practice options…</p>}{starting&&<p className={s.note} role="status">Preparing your test…</p>}{quickError&&!distribution&&<p className={s.inlineError} role="alert">{quickError}</p>}
    </section>
    {error&&<div className={s.error} role="alert">{error}<button className={s.secondary} type="button" disabled={busy||editing||saving} onClick={()=>void load()}>Retry</button></div>}
    <section className={s.mobileSection} aria-labelledby="mobile-attention-heading">
     <h2 id="mobile-attention-heading">Needs your attention</h2>
     <div className={`${s.mobileCard} ${s.mobileAttention}`}>
      <div className={s.mobileAttentionRow}><span className={s.mobileAttentionCopy}><strong>{weak&&focusPaper?weak.name:unexplored?unexplored.name:hasHistory?"Choose your next topic":"Take your first test"}</strong><span className={s.mobileSub}>{weak&&focusPaper?fmt(weak.accuracy)+"% accuracy · Focus area":unexplored?"Not practised yet":hasHistory?"Keep your preparation moving":"Start building your preparation"}</span></span>
       {weak&&focusPaper?<button className={s.mobileFocusAction} type="button" disabled={busy} onClick={()=>void startFocus(weak,focusPaper)}>Practise</button>:unexplored?<button className={s.mobileFocusAction} type="button" disabled={busy} onClick={()=>void startFocus(unexplored,unexplored.paperCode)}>Explore</button>:<Link className={s.mobileFocusAction} href="/practice/build-test">Start</Link>}</div>
      {weak&&focusPaper&&<div className={s.mobileFocusTrack} role="progressbar" aria-label="Focus area accuracy" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(Number(weak.accuracy),100)}><span style={{width:percent(Number(weak.accuracy),100)+"%"}}/></div>}
      {actionError&&<p className={s.inlineError} role="alert">{actionError}</p>}
     </div>
    </section>
    <section className={s.mobileSection} aria-labelledby="mobile-practice-heading"><h2 id="mobile-practice-heading">Practice</h2>
     <div className={s.mobileTiles}>
      {!revisionLoading&&revision&&revision.eligible>0?<button type="button" className={`${s.mobileCard} ${s.mobileTile}`} disabled={busy} onClick={()=>void startRevision()}><span className={s.mobileTileIcon}><Bookmark size={20} aria-hidden="true"/></span><span><strong>Smart Quiz</strong><small className={s.mobileSub}>{fmt(revision.eligible)} to revise</small></span></button>:<Link href="/personal-notebook" className={`${s.mobileCard} ${s.mobileTile}`}><span className={s.mobileTileIcon}><Bookmark size={20} aria-hidden="true"/></span><span><strong>Smart Quiz</strong><small className={s.mobileSub}>{revisionLoading?"Checking questions…":revision?"No questions to revise":"Open notebook"}</small></span></Link>}
      {[{href:"/practice/build-test",label:"Build a test",desc:"Your units and time",Icon:SlidersHorizontal},{href:"/practice#full-length-mocks",label:"Full mocks",desc:"Full-length tests",Icon:ClipboardList},{href:"/live-test",label:"Live tests",desc:upcoming&&upcomingLabel?upcomingLabel+" IST":"Test with others",Icon:Radio}].map(({href,label,desc,Icon})=><Link key={href} href={href} className={`${s.mobileCard} ${s.mobileTile}`}><span className={s.mobileTileIcon}><Icon size={20} aria-hidden="true"/></span><span><strong>{label}</strong><small className={s.mobileSub}>{desc}</small></span></Link>)}
     </div>{revisionError&&<p className={s.inlineError} role="alert">{revisionError}</p>}
    </section>
    <section className={s.mobileSection} aria-labelledby="mobile-results-heading"><div className={s.mobileSectionHead}><h2 id="mobile-results-heading">Recent results</h2><Link href="/analytics" className={s.link}>Analytics <ChevronRight size={15}/></Link></div>
     <div className={`${s.mobileCard} ${s.mobileResults}`}>{recent.length?recent.slice(0,2).map(a=>{const scorePercent=a.score!=null&&a.max_score!=null&&Number(a.max_score)>0?Math.round(Number(a.score)/Number(a.max_score)*100):null;return <Link key={a.id} href={"/practice/result?"+new URLSearchParams({attempt:a.id}).toString()} className={s.mobileResult}><span className={s.mobileResultBadge} aria-label={scorePercent===null?"Score unavailable":scorePercent+" percent of maximum marks"}>{scorePercent===null?"—":scorePercent+"%"}</span><span className={s.mobileResultCopy}><strong>{a.title}</strong><small className={s.mobileSub}>{a.submitted_at?new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"}).format(new Date(a.submitted_at)):"Completed"}</small></span><b className={s.mobileResultScore}>{a.score!=null&&a.max_score!=null?fmt(a.score)+"/"+fmt(a.max_score):"View"} <ChevronRight size={15}/></b></Link>}):<p className={s.note}>{recentResults===null?"Results unavailable.":"Complete a test to review your results here."}</p>}</div>
    </section>
    {safeNotices.length>0&&<a href={safeNotices[0].source_url} target="_blank" rel="noopener noreferrer" className={`${s.mobileCard} ${s.mobileNotice}`}><strong>NTA update <ExternalLink size={13} aria-hidden="true"/></strong>{safeNotices[0].title}</a>}
    <footer className={s.footer}><button className={s.textButton} type="button" disabled={busy||saving||editing} onClick={()=>void load()}><RefreshCw size={15} className={refreshing?s.spin:undefined}/>{refreshing?"Refreshing…":"Refresh dashboard"}</button></footer>
   </div>
   <div className={s.desktopHome}>
   <div className={s.welcome}><h1>Hello, {first}!</h1><span className={s.date}>{today?dateLabel(today):""}</span></div>
   {error&&<div className={s.error} role="alert">{error}<button className={s.secondary} type="button" disabled={busy||editing||saving} onClick={()=>void load()}>Retry</button></div>}
   <section className={s.signature} data-countdown={showCountdown} aria-labelledby="ambition-heading">
    <div className={s.signatureArt} aria-hidden="true"><svg viewBox="0 0 420 112" preserveAspectRatio="xMaxYMid slice"><g fill="none" stroke="#b9c8ff" strokeWidth="1">{Array.from({length:17},(_,i)=><ellipse key={i} cx="409" cy="100" rx={30+i*11} ry={60+i*11} transform="rotate(-42 409 100)"/>)}</g></svg></div>
    <div className={s.signatureCopy}><span className={s.signatureLabel}>MY AMBITION</span><h2 id="ambition-heading">UGC NET</h2><p className={s.signatureMeta}>{[profile?.subject,profile?.cycle].filter(Boolean).join(" · ")||"Set your exam goal"}</p></div>
    <div className={s.ambitionTarget} data-long={goal==="Assistant Professor"}><small>YOUR TARGET</small><strong>{goal||"Set goal"}</strong>{profile?.goal==="Both"&&<span className={s.targetExtra}>+ Assistant Professor</span>}</div>
    {showCountdown&&<div className={s.examCountdown}><strong>{countdown}</strong><small>{countdown===0?"Exam today":"Days to go"}</small></div>}
    <Link href="/profile" className={s.signatureEdit}>Edit goal <ChevronRight size={15} aria-hidden="true"/></Link>
   </section>
   {safeNotices.length>0&&<a className={s.officialStrip} href={safeNotices[0].source_url} target="_blank" rel="noopener noreferrer"><Megaphone size={21} aria-hidden="true"/><span className={s.officialCopy}><small>OFFICIAL UPDATE · NTA</small><strong>{safeNotices[0].title}</strong></span><span className={s.officialLink}>View notice <ExternalLink size={14} aria-hidden="true"/></span></a>}
   <div className={s.workspaceV4}>
    <section className={s.practiceAreaV4} aria-labelledby="prep-heading"><div className={s.sectionHead}><h2 id="prep-heading">Practice</h2><Link href="/practice" className={s.link}>All options <ChevronRight size={16}/></Link></div>
     <div className={s.practiceV4}><div className={s.quickV4}><div className={s.quickHeadingV4}><span className={s.prepIcon}><Zap size={23} aria-hidden="true"/></span><h3>Quick practice</h3></div><div className={s.quickChoices}><button type="button" disabled={busy} onClick={()=>void startQuick("ten")}><b>10 Qs</b><small>10 min</small></button><button type="button" disabled={busy} onClick={()=>void previewQuick()}><b>20 Qs</b><small>20 min</small></button></div></div>
      <div className={s.shortcutsV4}>{[{href:"/practice/build-test",label:"Build a test",Icon:SlidersHorizontal,tone:"teal"},{href:"/practice#full-length-mocks",label:"Full-length mocks",Icon:ClipboardList,tone:"amber"},{href:"/live-test",label:"Live tests",Icon:Radio,tone:"violet"}].map(({href,label,Icon,tone})=><Link key={href} href={href} className={s.shortcutV4} data-tone={tone}><Icon size={23} aria-hidden="true"/><strong>{label}</strong><ChevronRight size={18} aria-hidden="true"/></Link>)}</div></div>
      {upcoming&&upcomingLabel&&<Link href="/live-test" className={s.upcomingV4}><Radio size={23} aria-hidden="true"/><div className={s.recommendCopy}><small>UPCOMING LIVE TEST</small><h3>{upcoming.title}</h3><p>{upcomingLabel} IST · {fmt(upcoming.question_count)} Qs</p></div><span className={s.recLinkV4}>View <ChevronRight size={16}/></span></Link>}
      {quickLoading&&<p className={s.note} role="status">Preparing practice options…</p>}{starting&&<p className={s.note} role="status">Preparing your test…</p>}{quickError&&!distribution&&<p className={s.inlineError} role="alert">{quickError}</p>}
    </section>
    <div className={s.workspaceStats} data-editing={editing}>
     <section aria-labelledby="goal-heading" className={s.statSectionV5}><div className={s.sectionHead}><h2 id="goal-heading">Today's goal</h2><button type="button" className={s.textButton} disabled={!goals||busy||saving} aria-expanded={editing} onClick={()=>{if(goals)setDraft(goals.questions);setGoalError("");setEditing(v=>!v)}}>{editing?"Close":"Edit"}</button></div><div className={`${s.statPanelV4} ${s.goalPanelV5}`}><div className={s.goalVisualV5}>{dailyPercent!==null&&<div className={s.goalRingV5} role="img" aria-label={Math.round(dailyPercent)+" percent of daily goal"}><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="33" fill="none" stroke="#E9EDFF" strokeWidth="6"/><circle cx="40" cy="40" r="33" fill="none" stroke={dailyPercent>=100?"#15803d":"#3046b8"} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${dailyPercent/100*207.345} 207.345`} transform="rotate(-90 40 40)"/></svg><strong>{Math.round(dailyPercent)}%</strong></div>}<div className={s.goalCount}>{fmt(questionsToday)}{goals&&goals.questions>0?" / "+fmt(goals.questions):""} <small>questions</small></div></div>{goals&&goals.questions>0&&questionsToday!==null&&<div className={s.goalTrackV5}><Track value={questionsToday} total={goals.questions} label="Daily question goal"/></div>}{goals?.questions===0&&<p className={s.note}>Daily goal off.</p>}{analytics&&<div className={s.daysRow}><span>Last 7 days · {activeDays} active</span><div className={s.daysMarks}>{days.map(day=><span key={day} className={s.dayMark} data-active={(daily.get(day)||0)>0} data-today={day===today} role="img" aria-label={dateLabel(day)+": "+(daily.get(day)||0)+" questions"} title={dateLabel(day)+": "+(daily.get(day)||0)+" questions"}>{(daily.get(day)||0)>0?<Check size={13} aria-hidden="true"/>:<Minus size={12} aria-hidden="true"/>}</span>)}</div></div>}
     {editing&&<form className={s.goalEdit} onSubmit={saveGoal}><label>Questions per day<input type="number" min={0} max={1000} step={1} required value={Number.isNaN(draft)?"":draft} onChange={e=>setDraft(e.target.valueAsNumber)}/></label><p>Use 0 to switch off the goal.</p>{goalError&&<p className={s.inlineError} role="alert">{goalError}</p>}<button className={s.primary} type="submit" disabled={saving}>{saving?"Saving…":"Save goal"}</button></form>}</div>
     </section>
     <section className={s.statSectionV5} aria-labelledby="progress-heading"><div className={s.sectionHead}><h2 id="progress-heading">Your progress</h2><Link href="/analytics" className={s.link}>Analytics <ChevronRight size={15}/></Link></div><div className={`${s.statPanelV4} ${s.progressPanelV5}`}>
      {analytics&&overall?<div className={s.metrics}>{[{v:fmt(overall.unique_questions_attempted),l:"Questions"},{v:!hasHistory||Number(overall.answered_responses)<=0||overall.accuracy==null?"—":fmt(overall.accuracy)+"%",l:"Accuracy"},{v:fmt(overall.completed_tests),l:"Tests"}].map(({v,l})=><div key={l}><strong>{v}</strong><small>{l}</small></div>)}</div>:<p className={s.note}>{analytics?"Complete your first test to see your progress.":"Progress unavailable."}</p>}
      {delta!==null&&<div className={s.insightV4} data-negative={delta<0}><TrendingUp size={18} aria-hidden="true"/><span><strong>{delta>0?"+":""}{fmt(delta)} pp</strong> accuracy vs previous 7 days</span></div>}</div>
     </section>
    </div>
    <section className={s.recommendAreaV4} aria-labelledby="recommend-heading"><div className={s.sectionHead}><h2 id="recommend-heading">Recommended for you</h2></div><div className={s.recsV4}>
     <div className={s.recRowV4}><span className={s.recommendIcon}><Target size={22} aria-hidden="true"/></span><div className={s.recommendCopy}><h3>{weak&&focusPaper?weak.name:hasHistory?"Choose your next topic":"Take your first test"}</h3>{weak&&focusPaper&&<p>{fmt(weak.accuracy)}% accuracy · Focus area</p>}</div>{weak&&focusPaper?<button className={s.recLinkV4} type="button" disabled={busy} onClick={()=>void startFocus(weak,focusPaper)}>Practise <ArrowRight size={15}/></button>:<Link className={s.recLinkV4} href="/practice/build-test">Start <ArrowRight size={15}/></Link>}</div>
     {!revisionLoading&&revision&&revision.eligible>0&&<div className={s.recRowV4}><span className={s.recommendIcon} data-tone="violet"><Bookmark size={22} aria-hidden="true"/></span><div className={s.recommendCopy}><h3>Smart Quiz</h3><p>{fmt(revision.eligible)} questions to revise</p></div><button className={s.recLinkV4} type="button" disabled={busy} onClick={()=>void startRevision()}>Start <ArrowRight size={15}/></button></div>}
     {unexplored&&<div className={s.recRowV4}><span className={s.recommendIcon} data-tone="teal"><Compass size={22} aria-hidden="true"/></span><div className={s.recommendCopy}><h3>{unexplored.name}</h3><p>Not practised yet</p></div><button className={s.recLinkV4} type="button" disabled={busy} onClick={()=>void startFocus(unexplored,unexplored.paperCode)}>Explore <ArrowRight size={15}/></button></div>}
    </div>{actionError&&<p className={s.inlineError} role="alert">{actionError}</p>}{revisionError&&<p className={s.inlineError} role="alert">{revisionError}</p>}</section>
   </div>
   <section aria-labelledby="results-heading"><div className={s.sectionHead}><h2 id="results-heading">Recent results</h2><Link href="/analytics" className={s.link}>View analytics <ChevronRight size={16}/></Link></div><div className={`${s.panel} ${s.resultsPanel}`}>{recent.length?recent.map(a=><Link className={s.resultRow} key={a.id} href={"/practice/result?"+new URLSearchParams({attempt:a.id}).toString()}><ClipboardCheck size={20} aria-hidden="true"/><span><strong>{a.title}</strong><small>{a.submitted_at?dateLabel(istDate(a.submitted_at)):"Completed"}</small></span><b>{a.score!=null&&a.max_score!=null?fmt(a.score)+"/"+fmt(a.max_score):"View"}</b><ChevronRight size={16} aria-hidden="true"/></Link>):<p className={s.note}>{recentResults===null?"Results unavailable.":"Complete a test to review your results here."}</p>}</div></section>
   <footer className={s.footer}><span>Mock Buddy · Practice. Improve. Achieve.</span><button className={s.textButton} type="button" disabled={busy||saving||editing} onClick={()=>void load()}><RefreshCw size={15} className={refreshing?s.spin:undefined}/>{refreshing?"Refreshing…":"Refresh dashboard"}</button></footer>
   </div>
   <dialog ref={quickDialog} className={s.quickDialog} aria-labelledby="quick-dialog-title" onCancel={e=>{if(starting)e.preventDefault()}} onClose={()=>setDistribution(null)}><div className={s.dialogHead}><h2 id="quick-dialog-title">20-question practice</h2><button type="button" className={s.dialogClose} disabled={starting} aria-label="Close practice preview" onClick={()=>quickDialog.current?.close()}><X size={20}/></button></div>{distribution&&<><p className={s.note}>Sample distribution from the eligible bank ({fmt(distribution.selected)} questions). The actual random set may differ.</p><div className={s.dialogGroups}>{[{title:"Papers",items:distribution.papers},{title:"Units",items:distribution.units},{title:"Sources",items:distribution.sources}].map(({title,items})=>Array.isArray(items)&&items.length>0?<div key={title}><h3>{title}</h3>{items.map((item,i)=><div key={i}><span>{item.name}</span><b>{item.count}</b></div>)}</div>:null)}</div>{quickError&&<p className={s.inlineError} role="alert">{quickError}</p>}<button className={s.primary} type="button" disabled={busy} onClick={()=>void startQuick("twenty")}>{starting?"Preparing test…":"Start practice"} <ArrowRight size={17}/></button></>}</dialog>
  </main>}
 </div>;
}
