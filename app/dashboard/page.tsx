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

type Overall={completed_tests:number;unique_questions_attempted:number;answered_responses:number;accuracy:number|null;average_time_per_question?:number|null};
type Unit={id:string;name:string;paper_name:string;attempted:number;incorrect:number;accuracy:number|null};
type Attempt={id:string;title:string;started_at:string;submitted_at:string|null;score:number|null;max_score:number|null;correct_count?:number|null;incorrect_count?:number|null};
type Analytics={overall:Overall;papers:{paper_code:string;paper_name:string;subject_name:string}[];units:Unit[];consistency:{activity_date:string;questions:number}[];attempts:Attempt[]};
type QuickDistribution={selected:number;papers?:{name:string;count:number}[];units?:{name:string;count:number}[];sources?:{name:string;count:number}[]};
type CoverageUnit={id:string;name:string;total_questions:number;attempted_questions:number|null};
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
// Adaptive recommendations share one deterministic selection engine across layouts.
type Suggestion={key:string;tone:"focus"|"smart"|"explore"|"speed"|"maintain"|"ready";label:string;title:string;detail:string;action:string;unit?:{id:string;paperCode:string};href?:string;revision?:boolean};
function getRecommendations(analytics:Analytics|null,coverage:Coverage|null,revision:Revision|null,stage:string):Suggestion[]{
 const suggestions:Suggestion[]=[],usedUnits=new Set<string>(),usedKeys=new Set<string>();
 const bank=(coverage?.papers||[]).flatMap(p=>(Array.isArray(p.units)?p.units:[]).filter(u=>Number(u.total_questions)>0).map(u=>({...u,paperCode:p.paper_code})));
 const available=new Map(bank.map(u=>[u.id,u]));
 const units=Array.isArray(analytics?.units)?analytics.units:[];
 const history=Number(analytics?.overall?.completed_tests)>0;
 const add=(item:Suggestion)=>{if(suggestions.length>=3||usedKeys.has(item.key)||(item.unit&&usedUnits.has(item.unit.id)))return;usedKeys.add(item.key);if(item.unit)usedUnits.add(item.unit.id);suggestions.push(item)};
 const number=(value:unknown)=>value!==null&&value!==undefined&&Number.isFinite(Number(value));
 const weak=units.filter(u=>available.has(u.id)&&Number(u.attempted)>=5&&Number(u.incorrect)>0&&number(u.accuracy)&&Number(u.accuracy)<80&&Number(u.accuracy)>=0).sort((a,b)=>Number(a.accuracy)-Number(b.accuracy)||Number(b.attempted)-Number(a.attempted));
 const coverageRank=bank.filter(u=>number(u.attempted_questions)&&Number(u.attempted_questions)>=0&&Number(u.attempted_questions)<Number(u.total_questions)).sort((a,b)=>Number(a.attempted_questions)/Number(a.total_questions)-Number(b.attempted_questions)/Number(b.total_questions)||Number(b.total_questions)-Number(a.total_questions));
 const weakest=weak[0];if(weakest){const u=available.get(weakest.id)!;add({key:"accuracy",tone:"focus",label:"Improve accuracy",title:weakest.name,detail:fmt(weakest.accuracy)+"% accuracy · "+fmt(weakest.attempted)+" answers",action:"Practise",unit:{id:u.id,paperCode:u.paperCode}})}
 if(revision&&Number(revision.eligible)>0){add({key:"revision",tone:"smart",label:"Revise & reinforce",title:"Your revision questions",detail:fmt(revision.eligible)+" eligible questions",action:stage?"Revise":"Review",...(stage?{revision:true}:{href:"/personal-notebook"})})}
 const explore=coverageRank.find(u=>!usedUnits.has(u.id));if(explore)add({key:"coverage",tone:"explore",label:"Expand coverage",title:explore.name,detail:Number(explore.attempted_questions)===0?"Not practised yet":fmt(explore.attempted_questions)+" of "+fmt(explore.total_questions)+" questions explored",action:"Explore",unit:{id:explore.id,paperCode:explore.paperCode}});
 const second=weak.find(u=>!usedUnits.has(u.id));if(second){const u=available.get(second.id)!;add({key:"concepts",tone:"focus",label:"Strengthen concepts",title:second.name,detail:fmt(second.accuracy)+"% accuracy · "+fmt(second.incorrect)+" incorrect",action:"Practise",unit:{id:u.id,paperCode:u.paperCode}})}
 const timing=analytics?.overall?.average_time_per_question;
 if(history&&number(timing)&&Number(timing)>0&&Number(analytics?.overall?.answered_responses)>=10)add({key:"speed",tone:"speed",label:"Review your pace",title:"Solving speed",detail:fmt(timing)+" sec average per question",action:"Review",href:"/analytics"});
 const strong=units.filter(u=>available.has(u.id)&&!usedUnits.has(u.id)&&Number(u.attempted)>=10&&number(u.accuracy)&&Number(u.accuracy)>=80&&Number(u.accuracy)<=100).sort((a,b)=>Number(b.accuracy)-Number(a.accuracy)||Number(b.attempted)-Number(a.attempted))[0];
 if(strong){const u=available.get(strong.id)!;add({key:"mastery",tone:"maintain",label:"Maintain mastery",title:strong.name,detail:fmt(strong.accuracy)+"% accuracy",action:"Reinforce",unit:{id:u.id,paperCode:u.paperCode}})}
 // Catalogue and study-navigation fallbacks do not assert that an assessment exists.
 if(history)add({key:"mock",tone:"ready",label:"Exam readiness",title:"Full-length mocks",detail:"Browse available exam-style tests",action:"Explore",href:"/practice#full-length-mocks"});
 add({key:"builder",tone:"focus",label:history?"Practise with purpose":"Find your starting point",title:history?"Build your next test":"Take your first practice test",detail:"Choose available units and questions",action:"Start",href:"/practice/build-test"});
 if(!history)add({key:"coverage-plan",tone:"explore",label:"Plan your preparation",title:"Explore your syllabus",detail:"See topics and available questions",action:"Explore",href:"/analytics"});
 add({key:"notebook",tone:"smart",label:"Build a revision habit",title:"Your personal notebook",detail:"Review saved questions and mistakes",action:"Review",href:"/personal-notebook"});
 add({key:"mock",tone:"ready",label:"Exam readiness",title:"Full-length mocks",detail:"Browse available exam-style tests",action:"Explore",href:"/practice#full-length-mocks"});
 return suggestions;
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
   setRevision(null);void Promise.resolve(db.rpc("student_workspace_revision_counts",{p_exam_id:exam.id})).then(({data,error})=>{if(loadVersion.current===version)setRevision(!error&&typeof data?.eligible==="number"?data as Revision:null)}).catch(()=>{if(loadVersion.current===version)setRevision(null)}).finally(()=>{if(loadVersion.current===version)setRevisionLoading(false)});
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
 const upcomingLabel=upcoming?new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"}).format(new Date(upcoming.starts_at)):null;
 const busy=starting||quickLoading||refreshing;
 const remaining=goals&&goals.questions>0&&questionsToday!==null?Math.max(0,goals.questions-questionsToday):null;
 const remainingLabel=!goals||questionsToday===null?"Progress unavailable":goals.questions===0?"Daily goal off":remaining===0?"Goal completed":"Questions remaining";
 const accuracy=!hasHistory||!overall||Number(overall.answered_responses)<=0||overall.accuracy==null?"—":fmt(overall.accuracy)+"%";
 const goalMetrics=<div className={s.signatureMetrics}>{[{value:accuracy,label:"Accuracy",Icon:Target,tone:"accuracy"},{value:fmt(overall?.completed_tests),label:"Tests completed",Icon:ClipboardList,tone:"tests"}].map(({value,label,Icon,tone})=><div key={tone} className={s.signatureMetric} data-tone={tone}><span className={s.signatureMetricCopy}><strong>{value}</strong><small>{label}</small></span><span className={s.signatureMetricIcon}><Icon size={19} aria-hidden="true"/></span></div>)}</div>;
 const goalEditor=editing&&<form className={s.goalEdit} onSubmit={saveGoal}><label>Questions per day<input type="number" min={0} max={1000} step={1} required value={Number.isNaN(draft)?"":draft} onChange={e=>setDraft(e.target.valueAsNumber)}/></label><p>Use 0 to switch off the goal.</p>{goalError&&<p className={s.inlineError} role="alert">{goalError}</p>}<button className={s.primary} type="submit" disabled={saving}>{saving?"Saving…":"Save goal"}</button></form>;
 const compactGoal=<section className={s.signatureGoal} data-achieved={goalAchieved} aria-label="Today's goal"><div className={s.signatureGoalBody}>
  <div className={s.signatureGoalHead}><h2>Today's goal</h2><button type="button" disabled={!goals||busy||saving} aria-expanded={editing} onClick={()=>{if(goals)setDraft(goals.questions);setGoalError("");setEditing(v=>!v)}}>{editing?"Close":"Edit goal"}</button></div>
  {goals&&goals.questions>0&&questionsToday!==null?<><div className={s.signatureGoalAmount}><strong>{fmt(questionsToday)}<small> / {fmt(goals.questions)} questions</small></strong><span>{fmt(dailyPercent)}%</span></div><Track value={questionsToday} total={goals.questions} label="Today's question goal"/></>:<div className={s.signatureGoalAmount}><strong>{fmt(questionsToday)}<small> questions today</small></strong></div>}
 </div><div className={s.signatureGoalFoot}>{goalAchieved?<span className={s.goalAchievedInline}><Check size={15} aria-hidden="true"/> Goal achieved!</span>:<><span>{remainingLabel}</span>{remaining!==null&&goals&&goals.questions>0&&<strong>{fmt(remaining)}</strong>}</>}</div>{goalEditor}</section>;
 const suggestions=getRecommendations(analytics,coverage,revisionLoading?null:revision,stage);
 const recommendationList=<div className={s.buddyRecList}>{suggestions.map(r=><div key={r.key} className={s.buddyRecRow} data-tone={r.tone}><div className={s.buddyRecCopy}><small>{r.label}</small><strong>{r.title}</strong><span>{r.detail}</span></div>{r.unit?<button type="button" className={s.buddyRecAction} disabled={busy} onClick={()=>void startFocus(r.unit!,r.unit!.paperCode)}>{r.action}<ArrowRight size={13} aria-hidden="true"/></button>:r.revision?<button type="button" className={s.buddyRecAction} disabled={busy||!stage} onClick={()=>void startRevision()}>{r.action}<ArrowRight size={13} aria-hidden="true"/></button>:<Link className={s.buddyRecAction} href={r.href||"/practice"}>{r.action}<ArrowRight size={13} aria-hidden="true"/></Link>}</div>)}{actionError&&<p className={s.inlineError} role="alert">{actionError}</p>}{revisionError&&<p className={s.inlineError} role="alert">{revisionError}</p>}</div>;
 const smartReady=!revisionLoading&&!!revision&&revision.eligible>0;
 const tileContent=(label:string,detail:string,action:string,Icon:typeof Target)=><><span className={s.signatureTileBody}><span className={s.signatureTileIcon} data-mb-card-icon><Icon size={21} aria-hidden="true"/></span><span className={s.signatureTileCopy}><strong>{label}</strong><small>{detail}</small></span></span><span className={s.signatureTileAction}><span>{action}</span><span className={s.signatureTileArrow} data-mb-card-arrow><ArrowRight size={15} aria-hidden="true"/></span></span></>;
 const smartContent=tileContent("Smart Quiz",revisionLoading?"Checking questions…":smartReady?fmt(revision?.eligible)+" to revise":revision?"No questions to revise":"Open notebook",smartReady?"Start quiz":"Review notebook",Target);
 const practiceTiles=<div className={s.signatureTiles}>{smartReady?<button type="button" className={s.signatureTile} data-tone="smart" data-mb-card data-mb-ripple="on" disabled={busy||!stage} onClick={()=>void startRevision()}>{smartContent}</button>:<Link href="/personal-notebook" className={s.signatureTile} data-tone="smart" data-mb-card data-mb-ripple="on">{smartContent}</Link>}
 {[{href:"/practice/build-test",label:"Build a Test",desc:"Choose units and time",action:"Create test",Icon:SlidersHorizontal,tone:"build"},{href:"/practice#full-length-mocks",label:"Full mocks",desc:"Full-length tests",action:"Explore mocks",Icon:ClipboardList,tone:"mock"},{href:"/live-test",label:"Live tests",desc:upcoming&&upcomingLabel?upcomingLabel+" IST":"Test with others",action:"View live tests",Icon:Radio,tone:"live"}].map(({href,label,desc,action,Icon,tone})=><Link key={href} href={href} data-tone={tone} className={s.signatureTile} data-mb-card data-mb-ripple="on">{tileContent(label,desc,action,Icon)}</Link>)}</div>;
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
    {goalMetrics}{compactGoal}
    <section className={s.mobileQuickFinal} aria-labelledby="mobile-quick-heading"><h2 id="mobile-quick-heading"><Zap size={18} aria-hidden="true"/> Quick Practice</h2>{quickCards}{quickStatus}
    </section>
    {error&&<div className={s.error} role="alert">{error}<button className={s.secondary} type="button" disabled={busy||editing||saving} onClick={()=>void load()}>Retry</button></div>}
    <section className={s.mobileSection} aria-labelledby="mobile-attention-heading"><div className={s.buddyHeading}><h2 id="mobile-attention-heading">Let's Work on These</h2><p>Three small steps towards a better score.</p></div>{recommendationList}</section>
    <section className={s.mobileSection} aria-labelledby="mobile-practice-heading"><h2 id="mobile-practice-heading">Practice</h2>{practiceTiles}{revisionError&&<p className={s.inlineError} role="alert">{revisionError}</p>}</section>
    <section className={s.mobileUpdatesFinal} aria-labelledby="mobile-updates-heading"><div className={s.dpPanelHead}><h2 id="mobile-updates-heading">Latest Updates</h2>{safeNotices.length>1&&<button type="button" aria-expanded={allUpdates} onClick={()=>setAllUpdates(v=>!v)}>{allUpdates?"Show less":"View all"} ›</button>}</div>
     <DashboardUpdates rowClass={s.mobileUpdateFinalRow} iconClass={s.dpUpdateIcon} copyClass={s.dpUpdateCopy} limit={allUpdates?6:1}/>{safeNotices.length?safeNotices.slice(0,allUpdates?safeNotices.length:1).map(n=><a key={n.id} href={n.source_url} target="_blank" rel="noopener noreferrer" className={s.mobileUpdateFinalRow}><span className={s.dpUpdateIcon}><Megaphone size={19} aria-hidden="true"/></span><span className={s.dpUpdateCopy}><strong>{n.title}</strong><small>Official NTA update</small></span><ChevronRight size={17} aria-hidden="true"/></a>):<div className={`${s.mobileCard} ${s.mobileNotice}`}>{notices===null?"Updates temporarily unavailable.":"No active official updates."}</div>}
    </section>
    <footer className={s.footer}><button className={s.textButton} type="button" disabled={busy||saving||editing} onClick={()=>void load()}><RefreshCw size={15} className={refreshing?s.spin:undefined}/>{refreshing?"Refreshing…":"Refresh dashboard"}</button></footer>
   </div>
   <div className={s.desktopHome}>
    <section className={`${s.dpHero} ${s.signatureDesktopHero}`} aria-labelledby="dp-welcome">
     <div className={s.dpIntro}>
      <h1 id="dp-welcome">Hello, {first}!</h1><p>Ready for today's practice?</p>
      <span className={s.dpExamLabel}>MY EXAM</span><Link href="/profile?exam=1" className={s.dpExam} aria-label="View or edit your exam and goal"><span className={s.dpExamIcon}><GraduationCap size={22} aria-hidden="true"/></span><span className={s.dpExamCopy}><strong>{exam?.name||"Choose exam"}</strong><span>{[profile?.subject,profile?.cycle].filter(Boolean).join(" · ")||"Set your exam goal"}</span>{(profile?.goal||scheduleLabel)&&<span>{[profile?.goal==="Both"?"JRF & Assistant Professor":profile?.goal,scheduleLabel].filter(Boolean).join(" · ")}</span>}</span><ChevronRight size={17} aria-hidden="true"/></Link>
     </div>
     <div className={s.signatureDesktopProgress}>{goalMetrics}{compactGoal}</div>
     <section className={s.dpQuickFinal} aria-labelledby="dp-quick-heading"><h2 id="dp-quick-heading"><Zap size={20} aria-hidden="true"/> Quick Practice</h2>{quickCards}{quickStatus}</section>
    </section>
    {error&&<div className={s.error} role="alert">{error}<button className={s.secondary} type="button" disabled={busy||editing||saving} onClick={()=>void load()}>Retry</button></div>}
    <div className={s.dpGrid}>
     <section className={s.dpPanel} aria-labelledby="dp-practice-heading">
      <div className={s.dpPanelHead}><h2 id="dp-practice-heading">Practice</h2></div>
      {practiceTiles}{revisionError&&<p className={s.inlineError} role="alert">{revisionError}</p>}
     </section>
     <section className={s.dpPanel} aria-labelledby="dp-recommend-heading"><div className={s.buddyHeading}><h2 id="dp-recommend-heading">Let's Work on These</h2><p>Three small steps towards a better score.</p></div>{recommendationList}</section>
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
