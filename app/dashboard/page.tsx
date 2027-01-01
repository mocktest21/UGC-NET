"use client";
import {useActionToast} from "@/components/ui/ActionToasts";
import AchievementCelebration from "@/components/ui/AchievementCelebration";
import {recordFeature} from "@/lib/student/feature-usage";

import Link from "next/link";
import {InstallAppCard} from "@/components/pwa/PwaProvider";
import StudentWorkspaceHeader from "@/components/navigation/StudentWorkspaceHeader";
import {DashboardUpdates} from "@/components/notifications/NotificationProvider";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Activity, ArrowRight, Bell, BookOpen, Bookmark, Check, ChevronDown, ChevronRight, ClipboardList, Compass, ExternalLink, GraduationCap, House, LifeBuoy, LogOut, Megaphone, Minus, NotebookPen, Radio, RefreshCw, SlidersHorizontal, Target, Trophy, TrendingUp, UserRound, X, Zap } from "lucide-react";
import {readNavigationPracticeContext,type WorkspaceExam} from "@/lib/student/exam-workspace";
import {verifiedStudentForRead,invalidateStudentNavigation} from "@/lib/student/navigation-cache";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import theme from "@/app/styles/design-system.module.css";
import s from "./dashboard-home.module.css";

type Overall={completed_tests:number;unique_questions_attempted:number;answered_responses:number;accuracy:number|null};
type Unit={id:string;name:string;paper_name:string;attempted:number;incorrect:number;accuracy:number|null};
type Attempt={id:string;title:string;started_at:string;submitted_at:string|null;score:number|null;max_score:number|null;correct_count?:number|null;incorrect_count?:number|null};
type Analytics={overall:Overall;papers:{paper_code:string;paper_name:string;subject_name:string}[];units:Unit[];consistency:{activity_date:string;questions:number}[];attempts:Attempt[]};
type QuickDistribution={selected:number;papers?:{name:string;count:number}[];units?:{name:string;count:number}[];sources?:{name:string;count:number}[]};
type CoverageUnit={id:string;name:string;total_questions:number;attempted_questions:number};
type Coverage={papers:{paper_code:string;paper_name:string;units:CoverageUnit[]}[]};
type LiveNotice={id:string;title:string;starts_at:string;ends_at:string;question_count:number};
type Profile={subject:string|null;goal:string|null;cycle:string|null};
type ExamSchedule={status:string;start_date:string|null;end_date:string|null;expected_month:string|null};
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
 const toast=useActionToast();
 const [name,setName]=useState("Student");
 const [exam,setExam]=useState<WorkspaceExam|null>(null),[stage,setStage]=useState("");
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
 const [revisionError,setRevisionError]=useState("");
 const [examSchedule,setExamSchedule]=useState<ExamSchedule|null>(null);
 const [notices,setNotices]=useState<Notice[]|null>(null);
 const [loading,setLoading]=useState(true);
 const [refreshing,setRefreshing]=useState(false);
 const [error,setError]=useState("");
 const [actionError,setActionError]=useState("");
 const [starting,setStarting]=useState(false);
 const [editing,setEditing]=useState(false);
 const [allUpdates,setAllUpdates]=useState(false);
 const [draft,setDraft]=useState(50);
 const [saving,setSaving]=useState(false);
 const [goalError,setGoalError]=useState("");
 const [signingOut,setSigningOut]=useState(false);
 const [accountError,setAccountError]=useState("");
 const [today,setToday]=useState("");
 const [goalStudent,setGoalStudent]=useState(""),[celebrateGoal,setCelebrateGoal]=useState(false);
 const goalSeen=useRef(new Set<string>()),goalCelebrationTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>()=>{if(goalCelebrationTimer.current)clearTimeout(goalCelebrationTimer.current)},[]);
 const loadBusy=useRef(false),loadVersion=useRef(0);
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
  if(loadBusy.current)return;loadBusy.current=true;const version=++loadVersion.current;
  if(initial)setLoading(true);else setRefreshing(true);
  setError("");setActionError("");setToday(istDate(new Date()));
  try{
   const db=createSupabaseBrowserClient();
   if(!initial)invalidateStudentNavigation(db);
   const {data:{user},error:authError}=await verifiedStudentForRead(db);
   if(authError||!user){router.replace("/login");return;}
   if(user.user_metadata?.onboarding_completed!==true){router.replace("/onboarding");return;}
   setGoalStudent(user.id);
   setName(String(user.user_metadata?.full_name||user.user_metadata?.name||user.email?.split("@")[0]||"Student").trim()||"Student");
   const exam=await readNavigationPracticeContext(db,user.id,!initial);setExam(exam);const stages=exam.stages.filter(s=>exam.papers.some(p=>p.stage_id===s.id&&p.subjects.length));setStage(old=>stages.some(s=>s.id===old)?old:stages.length===1?stages[0].id:"");
   setRevisionLoading(true);setRevisionError("");
   void Promise.resolve(db.rpc("student_workspace_revision_counts",{p_exam_id:exam.id})).then(({data,error})=>{setRevision(!error&&typeof data?.eligible==="number"?data as Revision:null)}).catch(()=>setRevision(null)).finally(()=>setRevisionLoading(false));
   // Secondary information should not delay the daily goal and practice controls.
   setCoverage(null);setUpcoming(null);setNotices(null);setExamSchedule(null);
   void Promise.resolve(db.rpc("student_get_syllabus_tracker")).then(bank=>{if(loadVersion.current!==version)return;const b=bank.data as Coverage|null;setCoverage(!bank.error&&Array.isArray(b?.papers)?b:null)}).catch(()=>{});
   const newsRequest=exam.code==="UGC_NET"?db.from("nta_ugcnet_notices").select("id,title,source_url").eq("is_active",true).order("source_order",{ascending:true}).limit(6):Promise.resolve({data:[],error:null});
   void Promise.resolve(newsRequest).then(news=>{if(loadVersion.current===version)setNotices(news.error?null:(news.data||[]) as Notice[])}).catch(()=>{});
   if(exam.id)void (async()=>{
    const live=await db.from("tests").select("id,title,starts_at,ends_at").eq("exam_id",exam.id).eq("mode","live").eq("status","published").gt("starts_at",new Date().toISOString()).order("starts_at",{ascending:true}).limit(10);
    const candidates=(live.error?[]:live.data||[]).filter(t=>t.starts_at&&t.ends_at&&Date.parse(t.ends_at)>Date.parse(t.starts_at)&&Date.parse(t.starts_at)>Date.now());
    if(!candidates.length||loadVersion.current!==version)return;
    const {data:counts,error:countError}=await db.rpc("student_get_live_test_question_counts",{p_test_ids:candidates.map(t=>t.id)});
    if(!countError&&loadVersion.current===version){const match=candidates.find(t=>(counts||[]).some((row:any)=>row.test_id===t.id&&Number(row.question_count)>0));if(match){const count=(counts||[]).find((row:any)=>row.test_id===match.id);setUpcoming({...match,question_count:Number(count.question_count)});}}
   })().catch(()=>{});
   const [pref,stats,targets]=await Promise.all([
    db.from("student_exam_preferences").select("selected_subject_id,qualification_goal,target_exam_cycle,subjects(name)").eq("student_id",user.id).eq("exam_id",exam.id).maybeSingle(),
    db.rpc("student_get_analytics_v2",{p_from:null,p_to:null}),
    db.rpc("student_workspace_goal",{p_exam_id:exam.id})
   ]);
   const p=pref.data as any;
   const meta=user.user_metadata||{};
   const validGoal=(value:unknown)=>{if(typeof value!=="string")return null;const normalized=value.trim().toLowerCase();return ["JRF","Assistant Professor","Both"].find(item=>item.toLowerCase()===normalized)||null;};
   setProfile({subject:!pref.error&&p?(Array.isArray(p.subjects)?p.subjects[0]?.name??null:p.subjects?.name??null):null,goal:exam.code==="UGC_NET"?(validGoal(p?.qualification_goal)||validGoal(meta.qualification_goal)):p?.qualification_goal||null,cycle:p?.target_exam_cycle||(exam.code==="UGC_NET"&&typeof meta.target_attempt==="string"?meta.target_attempt:null)});
   const a=stats.data as Analytics|null;
   setAnalytics(!stats.error&&a?.overall&&Array.isArray(a.consistency)?{...a,attempts:Array.isArray(a.attempts)?a.attempts:[]}:null);
   const g=targets.error?null:{questions:Number(targets.data?.daily_question_target??50),mocks:Number(targets.data?.daily_mock_target??1)};
   setGoals(g);if(g)setDraft(g.questions);
   if(pref.error||stats.error||targets.error)setError("Some information is unavailable. You can still practise or refresh your desk.");
   if(!pref.error&&exam?.id&&p?.target_exam_cycle)void Promise.resolve(db.rpc("student_get_exam_schedule",{p_exam_id:exam.id})).then(schedule=>{if(!schedule.error&&loadVersion.current===version)setExamSchedule(schedule.data as ExamSchedule|null)}).catch(()=>{});
  }catch{setError("Your study desk could not be loaded. Refresh to try again.");}
  finally{loadBusy.current=false;setLoading(false);setRefreshing(false);}
 }
 useEffect(()=>{void load(true);},[]);
 async function saveGoal(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(goalBusy.current||!goals||!Number.isInteger(draft)||draft<0||draft>1000)return;
  goalBusy.current=true;setSaving(true);setGoalError("");
  try{
   const db=createSupabaseBrowserClient();const {data:{user},error:authError}=await db.auth.getUser();if(authError||!user)throw new Error("Sign-in required");
   if(!exam)throw Error("Primary exam unavailable.");const {error}=await db.rpc("student_workspace_goal",{p_exam_id:exam.id,p_questions:draft});
   if(error)throw error;setGoals({...goals,questions:draft});setEditing(false);toast({title:draft===0?"Daily goal turned off":"Daily goal updated",detail:draft===0?undefined:draft+" questions per day",key:"goal-save"});
  }catch{setGoalError("Could not save your goal. Please try again.");}
  finally{goalBusy.current=false;setSaving(false);}
 }
 async function startFocus(unit:Pick<Unit,"id">,paperCode:string){
  if(actionBusy.current)return;actionBusy.current=true;setStarting(true);setActionError("");
  try{
   const db=createSupabaseBrowserClient();
   const {data,error}=await db.rpc("student_start_workspace_practice",{p_exam_id:exam?.id,p_stage_id:stage||null,p_kind:"focus",p_request_id:crypto.randomUUID(),p_unit_id:unit.id});
   if(error||!data?.test_id||!data?.attempt_id)throw new Error("Practice unavailable");
   router.push("/practice/session?"+new URLSearchParams({test:data.test_id,attempt:data.attempt_id,minutes:String(Math.ceil(Number(data.duration_seconds||3000)/60))}).toString());
  }catch{setActionError("A focused set could not be started. Try again or build your own test.");actionBusy.current=false;setStarting(false);}
 }
 async function startRevision(){
  if(actionBusy.current||revisionLoading||!stage)return;actionBusy.current=true;setStarting(true);setRevisionError("");
  try{
   const db=createSupabaseBrowserClient();
   const {data,error}=await db.rpc("student_start_assessment",{p_request:{request_id:crypto.randomUUID(),mode:"smart_quiz",exam_id:exam?.id,stage_id:stage,source:"revision"}});
   if(error||!data?.test_id||!data?.attempt_id)throw new Error("No eligible questions");
   void recordFeature("smart_quiz",exam?.id);
   router.push("/practice/session?"+new URLSearchParams({test:data.test_id,attempt:data.attempt_id,minutes:String(Math.ceil(Number(data.duration_seconds||60)/60))}).toString());
  }catch{setRevisionError("A Smart Quiz could not be started. Review your notebook or try again.");actionBusy.current=false;setStarting(false);}
 }
 useEffect(()=>{if(distribution&&quickDialog.current&&!quickDialog.current.open)quickDialog.current.showModal();},[distribution]);
 async function startQuick(kind:"ten"|"twenty"){
  if(actionBusy.current||quickLoading||!stage)return;actionBusy.current=true;setStarting(true);setQuickError("");
  try{
   const db=createSupabaseBrowserClient();const {data,error}=await db.rpc("student_start_workspace_practice",{p_exam_id:exam?.id,p_stage_id:stage||null,p_kind:kind,p_request_id:crypto.randomUUID()});
   if(error||!data?.test_id||!data?.attempt_id)throw new Error("Practice unavailable");
   quickDialog.current?.close();setDistribution(null);
   router.push("/practice/session?"+new URLSearchParams({test:data.test_id,attempt:data.attempt_id,minutes:String(Math.ceil(Number(data.duration_seconds||(kind==="ten"?600:1200))/60))}).toString());
  }catch{setQuickError("Quick practice could not start. Try again or build a test.");actionBusy.current=false;setStarting(false);}
 }
 async function previewQuick(){
  if(actionBusy.current||quickLoading||!stage)return;actionBusy.current=true;setQuickLoading(true);setQuickError("");
  try{const {data,error}=await createSupabaseBrowserClient().rpc("student_workspace_quick_preview",{p_exam_id:exam?.id,p_stage_id:stage||null,p_question_count:20});if(error||!data||!Number.isFinite(Number(data.selected))||Number(data.selected)<=0)throw new Error("No questions available");setDistribution(data as QuickDistribution);}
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
 const daily=new Map((analytics?.consistency||[]).map(row=>[row.activity_date,Number(row.questions)||0]));
 const questionsToday=analytics?daily.get(today)||0:null;
 const dailyPercent=goals&&goals.questions>0&&questionsToday!==null?percent(questionsToday,goals.questions):null;
 const goalAchieved=!!goals&&goals.questions>0&&questionsToday!==null&&questionsToday>=goals.questions;
 useEffect(()=>{
  if(!goalAchieved){setCelebrateGoal(false);if(goalCelebrationTimer.current)clearTimeout(goalCelebrationTimer.current);return;}
  if(loading||refreshing||saving||!goalStudent||!exam?.id||!today)return;
  const storageKey="mb-daily-goal-achieved:"+goalStudent+":"+exam.id;
  const dailyKey=storageKey+":"+today;
  if(goalSeen.current.has(dailyKey))return;
  try{if(localStorage.getItem(storageKey)===today){goalSeen.current.add(dailyKey);return}}catch{}
  goalSeen.current.add(dailyKey);
  try{localStorage.setItem(storageKey,today)}catch{}
  setCelebrateGoal(true);
  if(goalCelebrationTimer.current)clearTimeout(goalCelebrationTimer.current);
  goalCelebrationTimer.current=setTimeout(()=>setCelebrateGoal(false),1500);
  try{if(localStorage.getItem("mb-countdown-haptics")!=="off"&&navigator.maxTouchPoints>0&&typeof navigator.vibrate==="function"&&document.visibilityState==="visible")navigator.vibrate([25,45,35])}catch{}
 },[goalAchieved,loading,refreshing,saving,goalStudent,exam?.id,today]);
 const safeNotices=(notices||[]).filter(n=>/^https?:\/\//i.test(n.source_url));
 const examDate=examSchedule?.start_date||null;
 const countdown=examDate&&today&&/^\d{4}-\d{2}-\d{2}$/.test(examDate)?dayNum(examDate)-dayNum(today):null;
 const showCountdown=countdown!==null&&Number.isFinite(countdown)&&countdown>=0;
 const scheduleLabel=(()=>{if(!profile?.cycle)return null;if(!examSchedule)return "Exam date awaited";const s=examSchedule;if(s.status==="completed")return "Cycle completed";if(s.status==="postponed")return "Revised date awaited";if(s.status==="awaited"){return s.expected_month?"Expected "+new Date(s.expected_month+"T00:00:00Z").toLocaleDateString("en-IN",{month:"short",year:"numeric",timeZone:"UTC"}):"Exam date awaited";}if(s.start_date&&s.end_date&&s.end_date!==s.start_date){return (s.status==="tentative"?"Tentative: ":"Exam window: ")+dateLabel(s.start_date)+" – "+dateLabel(s.end_date);}if(showCountdown)return (s.status==="tentative"?"Tentative: ":"")+(countdown===0?"Exam today":countdown+" days to go");if(s.start_date)return (s.status==="tentative"?"Tentative date: ":"Exam date: ")+dateLabel(s.start_date);return "Exam date awaited";})();
 const unexplored=(coverage?.papers||[]).flatMap(p=>(Array.isArray(p.units)?p.units:[]).filter(u=>Number(u.total_questions)>0&&u.attempted_questions!==null&&Number(u.attempted_questions)===0).map(u=>({...u,paperCode:p.paper_code}))).find(u=>u.id!==weak?.id);
 const upcomingLabel=upcoming?new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"}).format(new Date(upcoming.starts_at)):null;
 const busy=starting||quickLoading||refreshing;
 const remaining=goals&&goals.questions>0&&questionsToday!==null?Math.max(0,goals.questions-questionsToday):null;
 const remainingLabel=!goals||questionsToday===null?"Progress unavailable":goals.questions===0?"Daily goal off":remaining===0?"Goal completed":"Questions remaining";
 const accuracy=!hasHistory||!overall||Number(overall.answered_responses)<=0||overall.accuracy==null?"—":fmt(overall.accuracy)+"%";
 const goalMetrics=<div className={s.finalMetrics}><div className={s.finalMetric}><Activity size={21} aria-hidden="true"/><span><strong>{accuracy}</strong><small>Overall accuracy</small></span></div><div className={s.finalMetric}><ClipboardList size={21} aria-hidden="true"/><span><strong>{fmt(overall?.completed_tests)}</strong><small>Tests completed</small></span></div></div>;
 const stageChoices=exam?.stages.filter(g=>exam.papers.some(p=>p.stage_id===g.id&&p.subjects.length))||[];
 const stagePicker=stageChoices.length>1?<label style={{display:"grid",gap:4,fontSize:12,marginBottom:8}}>Exam stage<select value={stage} disabled={busy} onChange={e=>{setStage(e.target.value);setDistribution(null);setQuickError("")}} style={{padding:7,borderRadius:7,color:"#172033",background:"#fff",border:"1px solid #dce3ef"}}><option value="">Choose stage</option>{stageChoices.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>:null;
 const quickCards=<>{stagePicker}<div className={s.finalQuickCards}>{[10,20].map(n=><button key={n} type="button" className={s.finalQuickCard} data-mb-card data-mb-ripple="on" data-primary={n===10} disabled={busy||!stage} aria-label={n+" questions"} onClick={()=>{if(n===10)void startQuick("ten");else void previewQuick();}}><span className={s.finalQuickCount} data-mb-card-icon>{n}</span><span className={s.finalQuickCopy}><strong>Questions</strong><small>{exam?.code==="UGC_NET"?n+" min":"Timed practice"}</small></span><ArrowRight size={19} aria-hidden="true" data-mb-card-arrow/></button>)}</div></>;
 const quickStatus=<>{quickLoading&&<p className={s.note} role="status">Preparing practice options…</p>}{starting&&<p className={s.note} role="status">Preparing your test…</p>}{quickError&&!distribution&&<p className={s.inlineError} role="alert">{quickError}</p>}</>;
 return <div className={`${theme.theme} ${s.page} ${s.mobilePremiumPage}`}>
  <StudentWorkspaceHeader name={name}/>
  {!loading&&!refreshing&&!error&&!starting&&!quickLoading&&!distribution&&!editing&&!saving&&!signingOut&&goalStudent&&exam?.id&&overall&&<AchievementCelebration key={goalStudent+":"+exam.id} scope={goalStudent+":"+exam.id} completed={overall.completed_tests} unique={overall.unique_questions_attempted}/>}
  {celebrateGoal&&goalAchieved&&<div className={s.goalAchievementToast} data-mb-goal-toast role="status"><span className={s.goalAchievementIcon}><Trophy size={22} aria-hidden="true"/></span><div><strong>Daily goal achieved!</strong><small>Every attempt brings you closer.</small></div></div>}
  {!loading&&<div className={s.mobileHeroShell}><div className={s.mobileHero}>
    <div className={s.mobileGreeting}><span>Welcome back</span><h1>{first}!</h1></div>
    <Link href="/profile?exam=1" className={s.mobileExam} aria-label="View or edit your exam and goal">
     <span className={s.mobileExamIcon}><GraduationCap size={18} aria-hidden="true"/></span><div className={s.mobileExamCopy}><small>My exam</small><strong>{exam?.name||"Choose exam"}</strong></div><ChevronRight size={15} aria-hidden="true"/>
    </Link>
   </div></div>}
  {loading?<MockMasterLoading title="Preparing your dashboard…"/>:<main className={s.content}>
   <div className={s.mobileHome}>
    <section className={`${s.mobileCard} ${s.mobileGoal}`} data-achieved={goalAchieved} aria-labelledby="mobile-goal-heading">
     <div className={s.mobileGoalTitle}><h2 id="mobile-goal-heading">Today's goal</h2><button type="button" disabled={!goals||busy||saving} aria-expanded={editing} onClick={()=>{if(goals)setDraft(goals.questions);setGoalError("");setEditing(v=>!v)}}>{editing?"Close":"Edit goal"}</button></div>
     <div className={s.mobileGoalCompact}>
      <div className={s.mobileGoalProgress}><div className={s.mobileGoalAmount}>{goalAchieved?<span className={s.goalAchievedInline}><Check size={17} aria-hidden="true"/> Goal achieved!</span>:<><strong>{fmt(remaining)}</strong><small>{remainingLabel==="Questions remaining"?"remaining":remainingLabel}</small></>}</div>
       {goals&&goals.questions>0&&questionsToday!==null?<><Track value={questionsToday} total={goals.questions} label="Today's question goal"/><small className={s.mobileGoalCompleted}>{fmt(questionsToday)} of {fmt(goals.questions)} completed</small></>:<small className={s.mobileGoalCompleted}>{questionsToday===null?"Progress unavailable":fmt(questionsToday)+" questions today"}</small>}
      </div>
      <div className={s.mobileGoalMetrics}><div><strong>{accuracy}</strong><small>Accuracy</small></div><div><strong>{fmt(overall?.completed_tests)}</strong><small>Tests completed</small></div></div>
     </div>
     {editing&&<form className={s.goalEdit} onSubmit={saveGoal}><label>Questions per day<input type="number" min={0} max={1000} step={1} required value={Number.isNaN(draft)?"":draft} onChange={e=>setDraft(e.target.valueAsNumber)}/></label><p>Use 0 to switch off the goal.</p>{goalError&&<p className={s.inlineError} role="alert">{goalError}</p>}<button className={s.primary} type="submit" disabled={saving}>{saving?"Saving…":"Save goal"}</button></form>}
    </section>
    <section className={s.mobileQuickFinal} aria-labelledby="mobile-quick-heading"><h2 id="mobile-quick-heading"><Zap size={18} aria-hidden="true"/> Quick Practice</h2>{quickCards}{quickStatus}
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
      {!revisionLoading&&revision&&revision.eligible>0?<button type="button" className={`${s.mobileCard} ${s.mobileTile}`} data-mb-card data-mb-ripple="on" data-tone="smart" disabled={busy||!stage} onClick={()=>void startRevision()}><span className={s.mobileTileIcon} data-mb-card-icon><Target size={20} aria-hidden="true"/></span><span><strong>Smart Quiz</strong><small className={s.mobileSub}>{fmt(revision.eligible)} to revise</small></span></button>:<Link href="/personal-notebook" className={`${s.mobileCard} ${s.mobileTile}`} data-mb-card data-mb-ripple="on" data-tone="smart"><span className={s.mobileTileIcon} data-mb-card-icon><Target size={20} aria-hidden="true"/></span><span><strong>Smart Quiz</strong><small className={s.mobileSub}>{revisionLoading?"Checking questions…":revision?"No questions to revise":"Open notebook"}</small></span></Link>}
      {[{href:"/practice/build-test",label:"Build a test",desc:"Choose units and time",Icon:SlidersHorizontal,tone:"build"},{href:"/practice#full-length-mocks",label:"Full mocks",desc:"Full-length tests",Icon:ClipboardList,tone:"mock"},{href:"/live-test",label:"Live tests",desc:upcoming&&upcomingLabel?upcomingLabel+" IST" :"Test with others",Icon:Radio,tone:"live"}].map(({href,label,desc,Icon,tone})=><Link key={href} href={href} data-tone={tone} className={`${s.mobileCard} ${s.mobileTile}`} data-mb-card data-mb-ripple="on"><span className={s.mobileTileIcon} data-mb-card-icon><Icon size={20} aria-hidden="true"/></span><span><strong>{label}</strong><small className={s.mobileSub}>{desc}</small></span></Link>)}
     </div>{revisionError&&<p className={s.inlineError} role="alert">{revisionError}</p>}
    </section>
    <section className={s.mobileUpdatesFinal} aria-labelledby="mobile-updates-heading"><div className={s.dpPanelHead}><h2 id="mobile-updates-heading">Latest Updates</h2>{safeNotices.length>1&&<button type="button" aria-expanded={allUpdates} onClick={()=>setAllUpdates(v=>!v)}>{allUpdates?"Show less":"View all"} ›</button>}</div>
     <DashboardUpdates rowClass={s.mobileUpdateFinalRow} iconClass={s.dpUpdateIcon} copyClass={s.dpUpdateCopy} limit={allUpdates?6:1}/>{safeNotices.length?safeNotices.slice(0,allUpdates?safeNotices.length:1).map(n=><a key={n.id} href={n.source_url} target="_blank" rel="noopener noreferrer" className={s.mobileUpdateFinalRow}><span className={s.dpUpdateIcon}><Megaphone size={19} aria-hidden="true"/></span><span className={s.dpUpdateCopy}><strong>{n.title}</strong><small>Official NTA update</small></span><ChevronRight size={17} aria-hidden="true"/></a>):<div className={`${s.mobileCard} ${s.mobileNotice}`}>{notices===null?"Updates temporarily unavailable.":"No active official updates."}</div>}
    </section>
    <footer className={s.footer}><button className={s.textButton} type="button" disabled={busy||saving||editing} onClick={()=>void load()}><RefreshCw size={15} className={refreshing?s.spin:undefined}/>{refreshing?"Refreshing…":"Refresh dashboard"}</button></footer>
   </div>
   <div className={s.desktopHome}>
    <section className={s.dpHero} aria-labelledby="dp-welcome">
     <svg className={s.dpArt} viewBox="0 0 1440 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g fill="none" stroke="#bdc7ff" strokeWidth="1.2" opacity=".13">{Array.from({length:33},(_,i)=><ellipse key={i} cx="1440" cy="0" rx={35+i*32} ry={40+i*24} transform="rotate(-12 1440 0)"/>)}</g></svg>
     <div className={s.dpIntro}>
      <h1 id="dp-welcome">Hello, {first}!</h1><p>Ready for today's practice?</p>
      <span className={s.dpExamLabel}>MY EXAM</span><Link href="/profile?exam=1" className={s.dpExam} aria-label="View or edit your exam and goal"><span className={s.dpExamIcon}><GraduationCap size={22} aria-hidden="true"/></span><span className={s.dpExamCopy}><strong>{exam?.name||"Choose exam"}</strong><span>{[profile?.subject,profile?.cycle].filter(Boolean).join(" · ")||"Set your exam goal"}</span>{(profile?.goal||scheduleLabel)&&<span>{[profile?.goal==="Both"?"JRF & Assistant Professor":profile?.goal,scheduleLabel].filter(Boolean).join(" · ")}</span>}</span><ChevronRight size={17} aria-hidden="true"/></Link>
     </div>
     <div className={s.dpGoalFinal} data-achieved={goalAchieved}>
      <div className={s.dpGoalHead}><h2>Today's goal</h2><button className={s.dpEdit} type="button" disabled={!goals||busy||saving} aria-expanded={editing} onClick={()=>{if(goals)setDraft(goals.questions);setGoalError("");setEditing(v=>!v)}}>{editing?"Close":"Edit goal"}</button></div>
      <div className={s.dpGoalContentFinal}>
      <div className={s.dpRing} role="img" aria-label={goals&&goals.questions>0&&questionsToday!==null?questionsToday+" of "+goals.questions+" questions today":"Questions today: "+fmt(questionsToday)}>
       <svg viewBox="0 0 126 126" aria-hidden="true"><circle cx="63" cy="63" r="55" fill="none" stroke="#ffffff30" strokeWidth="12"/>{dailyPercent!==null&&dailyPercent>0&&<circle cx="63" cy="63" r="55" fill="none" stroke={goalAchieved?"#4ade80":"#ffd36b"} strokeWidth="12" strokeLinecap="round" strokeDasharray={`${dailyPercent/100*345.575} 345.575`} transform="rotate(-90 63 63)"/>}</svg>
       <span className={s.dpRingText}><strong>{fmt(questionsToday)}</strong><small>{goals&&goals.questions>0?"of "+fmt(goals.questions):"today"}</small></span>
      </div>
       <div className={s.finalRemaining}>{goalAchieved?<span className={s.goalAchievedInline}><Check size={19} aria-hidden="true"/> Goal achieved!</span>:<><strong>{fmt(remaining)}</strong><small>{remainingLabel}</small></>}</div>{goalMetrics}
      </div>
       {editing&&<form className={s.goalEdit} onSubmit={saveGoal}><label>Questions per day<input type="number" min={0} max={1000} step={1} required value={Number.isNaN(draft)?"":draft} onChange={e=>setDraft(e.target.valueAsNumber)}/></label><p>Use 0 to switch off the goal.</p>{goalError&&<p className={s.inlineError} role="alert">{goalError}</p>}<button className={s.primary} type="submit" disabled={saving}>{saving?"Saving…":"Save goal"}</button></form>}
     </div>
     <section className={s.dpQuickFinal} aria-labelledby="dp-quick-heading"><h2 id="dp-quick-heading"><Zap size={20} aria-hidden="true"/> Quick Practice</h2>{quickCards}{quickStatus}</section>
    </section>
    {error&&<div className={s.error} role="alert">{error}<button className={s.secondary} type="button" disabled={busy||editing||saving} onClick={()=>void load()}>Retry</button></div>}
    <div className={s.dpGrid}>
     <section className={s.dpPanel} aria-labelledby="dp-practice-heading">
      <div className={s.dpPanelHead}><h2 id="dp-practice-heading">Practice</h2></div>
      <div className={s.dpTiles}>{[{href:"/personal-notebook",label:"Notebook",desc:"Your saved questions",Icon:Bookmark,tone:"notebook"},{href:"/practice/build-test",label:"Build a test",desc:"Choose your units and time",Icon:SlidersHorizontal,tone:"build"},{href:"/practice#full-length-mocks",label:"Full mocks",desc:"Full-length tests",Icon:ClipboardList,tone:"mock"},{href:"/live-test",label:"Live tests",desc:upcoming&&upcomingLabel?upcomingLabel+" IST":"Test with others",Icon:Radio,tone:"live"}].map(({href,label,desc,Icon,tone})=><Link key={href} href={href} data-tone={tone} className={s.dpTile} data-mb-card data-mb-ripple="on"><span className={s.dpTileIcon} data-mb-card-icon><Icon size={21} aria-hidden="true"/></span><strong>{label}</strong><small>{desc}</small></Link>)}</div>
     </section>
     <section className={s.dpPanel} aria-labelledby="dp-recommend-heading"><div className={s.dpPanelHead}><h2 id="dp-recommend-heading">Recommended for you</h2></div>
      <div className={s.dpRecList}>
       <div className={s.dpRec} data-tone="focus"><span className={s.dpRecIcon}><Activity size={22} aria-hidden="true"/></span><span className={s.dpRecCopy}><strong>{weak&&focusPaper?weak.name:hasHistory?"Choose your next topic":"Take your first test"}</strong><small>{weak&&focusPaper?fmt(weak.accuracy)+"% accuracy · Focus area":"Build your preparation"}</small></span>{weak&&focusPaper?<button className={s.dpRecAction} type="button" disabled={busy} onClick={()=>void startFocus(weak,focusPaper)}>Practise</button>:<Link className={s.dpRecAction} href="/practice/build-test">Start</Link>}</div>
       <div className={s.dpRec} data-tone="smart"><span className={s.dpRecIcon}><Target size={23} aria-hidden="true"/></span><span className={s.dpRecCopy}><strong>Smart Quiz</strong><small>{revisionLoading?"Checking questions…":revision&&revision.eligible>0?fmt(revision.eligible)+" questions to revise":revision?"No questions to revise":"Open your notebook"}</small></span>{!revisionLoading&&revision&&revision.eligible>0?<button type="button" className={s.dpRecAction} disabled={busy||!stage} onClick={()=>void startRevision()}>Start</button>:<Link className={s.dpRecAction} href="/personal-notebook">Review</Link>}</div>
       {unexplored&&<div className={s.dpRec} data-tone="explore"><span className={s.dpRecIcon}><Compass size={22} aria-hidden="true"/></span><span className={s.dpRecCopy}><strong>{unexplored.name}</strong><small>Not practised yet</small></span><button className={s.dpRecAction} type="button" disabled={busy} onClick={()=>void startFocus(unexplored,unexplored.paperCode)}>Explore</button></div>}
      </div>{actionError&&<p className={s.inlineError} role="alert">{actionError}</p>}{revisionError&&<p className={s.inlineError} role="alert">{revisionError}</p>}
     </section>
     <section className={`${s.dpPanel} ${s.dpUpdates}`} aria-labelledby="dp-updates-heading"><div className={s.dpPanelHead}><h2 id="dp-updates-heading"><Megaphone size={21} aria-hidden="true"/> Latest Updates</h2><button type="button" aria-expanded={allUpdates} onClick={()=>setAllUpdates(v=>!v)}>{allUpdates?"Show less":"View all"} <span aria-hidden="true">›</span></button></div>
      <div className={s.dpUpdatesList}><DashboardUpdates rowClass={s.dpUpdateRow} iconClass={s.dpUpdateIcon} copyClass={s.dpUpdateCopy} limit={allUpdates?6:2}/>{safeNotices.length?safeNotices.slice(0,allUpdates?safeNotices.length:3).map(n=><a className={s.dpUpdateRow} key={n.id} href={n.source_url} target="_blank" rel="noopener noreferrer"><span className={s.dpUpdateIcon}><ClipboardList size={21} aria-hidden="true"/></span><span className={s.dpUpdateCopy}><small>Official NTA update</small><strong>{n.title}</strong></span><ChevronRight size={16} aria-hidden="true"/></a>):<p className={s.dpUpdatesEmpty}>{notices===null?"Updates are temporarily unavailable.":"No active official updates."}</p>}
      {exam?.code==="UGC_NET"&&(allUpdates||safeNotices.length===0)&&<a href="https://ugcnet.nta.nic.in/" className={s.link} target="_blank" rel="noopener noreferrer">Official NTA website <ExternalLink size={14} aria-hidden="true"/></a>}</div>
     </section>
    </div>
    {safeNotices.length>0&&<a className={s.dpTicker} href={safeNotices[0].source_url} target="_blank" rel="noopener noreferrer"><strong>NTA Update ↗</strong><span>{safeNotices[0].title}</span></a>}
    <footer className={s.dpFooter}><span>Mock Buddy · Practice. Improve. Achieve.</span><button className={s.textButton} type="button" disabled={busy||saving||editing} onClick={()=>void load()}><RefreshCw size={15} className={refreshing?s.spin:undefined}/>{refreshing?"Refreshing…":"Refresh dashboard"}</button></footer>
   </div>
   <InstallAppCard/>
   <dialog ref={quickDialog} className={s.quickDialog} aria-labelledby="quick-dialog-title" onCancel={e=>{if(starting)e.preventDefault()}} onClose={()=>setDistribution(null)}><div className={s.dialogHead}><h2 id="quick-dialog-title">20-question practice</h2><button type="button" className={s.dialogClose} disabled={starting} aria-label="Close practice preview" onClick={()=>quickDialog.current?.close()}><X size={20}/></button></div>{distribution&&<><p className={s.note}>Sample distribution from the eligible bank ({fmt(distribution.selected)} questions). The actual random set may differ.</p><div className={s.dialogGroups}>{[{title:"Papers",items:distribution.papers},{title:"Units",items:distribution.units},{title:"Sources",items:distribution.sources}].map(({title,items})=>Array.isArray(items)&&items.length>0?<div key={title}><h3>{title}</h3>{items.map((item,i)=><div key={i}><span>{item.name}</span><b>{item.count}</b></div>)}</div>:null)}</div>{quickError&&<p className={s.inlineError} role="alert">{quickError}</p>}<button className={s.primary} type="button" disabled={busy} onClick={()=>void startQuick("twenty")}>{starting?"Preparing test…":"Start practice"} <ArrowRight size={17}/></button></>}</dialog>
  </main>}
 </div>;
}
