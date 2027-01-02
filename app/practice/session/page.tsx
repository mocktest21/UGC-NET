"use client";
import MatchingQuestionText from "@/components/ui/MatchingQuestionText";
import {parseInlineStimulusTable} from "@/lib/questions/matching-json";
import BrandLogo from "@/components/brand/BrandLogo";
import {useBookmarkFeedback} from "@/components/ui/BookmarkFeedback";

import {Check,Bookmark,ArrowLeft,ArrowRight,X,Clock,Flag,Grid3X3,ZoomIn,LogOut} from "lucide-react";

import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {useRouter} from "next/navigation";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import "./session.css";
import QuestionReportButton from "@/components/question-report/QuestionReportButton";
import TestSessionLoading from "./loading";

const hasResponse=(value:any):boolean=>value!==undefined&&value!==null&&(typeof value==="string"?value.trim().length>0:Array.isArray(value)?value.length>0:typeof value==="object"?Object.keys(value).length>0:true);
type TimingSegment={segment_id:string;test_question_id:string;started_ms:number;ended_ms:number};
type RuleClock={timing_mode:string;server_time:string;timer_started_at:string|null;expires_at:string|null;active_key:string|null;window_ends_at:string|null;remaining_seconds:number|null;window_remaining_seconds:number|null};
type Option={id?:string;value?:string;text?:string;label?:string;[key:string]:unknown};
type Q={id:string;questionId:string;type:string;prompt:any;stimulus:any;groupId:string|null;groupOrder:number|null;options:Option[];marks:number;negative:number;responseId:string};
export default function PracticeSessionPage(){
 const router=useRouter();
 const [params,setParams]=useState<URLSearchParams|null>(null);
 useEffect(()=>{setParams(new URLSearchParams(window.location.search));},[]);
 const [db]=useState(()=>typeof window==="undefined"?null:createSupabaseBrowserClient());
 const [questions,setQuestions]=useState<Q[]>([]);
 const [assetUrls,setAssetUrls]=useState<Record<string,string>>({});
 const [answers,setAnswers]=useState<Record<string,any>>({});
 const [review,setReview]=useState<string[]>([]);
 const [bookmarked,setBookmarked]=useState<string[]>([]);
 const [current,setCurrent]=useState(0);
 const [visited,setVisited]=useState<number[]>([0]);
 const [seconds,setSeconds]=useState(0),[overallSeconds,setOverallSeconds]=useState(0),[clock,setClock]=useState<RuleClock|null>(null),[refresh,setRefresh]=useState(0),[totalQuestions,setTotalQuestions]=useState(0),[savedTotal,setSavedTotal]=useState(0),[boundary,setBoundary]=useState(false);const clockBase=useRef<{at:number;overall:number;window:number}|null>(null),sectionChange=useRef(false);const untimed=clock?.timing_mode==="untimed",sectional=!!clock&&["per_paper","per_section"].includes(clock.timing_mode);
 const [loading,setLoading]=useState(true),[error,setError]=useState("");
 const [testStarted,setTestStarted]=useState(false);
 const [launchCountdown,setLaunchCountdown]=useState<number|null>(null);
 const [hapticSupported,setHapticSupported]=useState(false),[hapticEnabled,setHapticEnabled]=useState(true);
 const [selectionPulse,setSelectionPulse]=useState<{question:string;option:string}|null>(null);
 const lastHapticCount=useRef<number|null>(null);
 const hapticPreference=useRef(true);
 useEffect(()=>{
  setHapticSupported(typeof navigator.vibrate==="function"&&navigator.maxTouchPoints>0);
  try{const enabled=localStorage.getItem("mb-countdown-haptics")!=="off";hapticPreference.current=enabled;setHapticEnabled(enabled)}catch{}
 },[]);
 const toggleCountdownHaptics=()=>{
  const enabled=!hapticPreference.current;hapticPreference.current=enabled;setHapticEnabled(enabled);
  try{localStorage.setItem("mb-countdown-haptics",enabled?"on":"off")}catch{}
 };
 const countdownHaptic=useCallback((pattern:number|number[])=>{
  if(!hapticPreference.current||typeof navigator.vibrate!=="function"||navigator.maxTouchPoints<=0||document.visibilityState!=="visible")return;
  try{navigator.vibrate(pattern)}catch{}
 },[]);
 useEffect(()=>{
  if(launchCountdown===null||launchCountdown<=0||lastHapticCount.current===launchCountdown)return;
  lastHapticCount.current=launchCountdown;
  countdownHaptic(launchCountdown===1?55:launchCountdown===2?40:25);
 },[launchCountdown,countdownHaptic]);
 const [submitted,setSubmitted]=useState(false),[confirm,setConfirm]=useState(false),[studentId,setStudentId]=useState("");
 const [saving,setSaving]=useState(false),[showPalette,setShowPalette]=useState(false),[showExitConfirm,setShowExitConfirm]=useState(false),[saveError,setSaveError]=useState(""),[expiresAt,setExpiresAt]=useState<string|null>(null);
 const [font,setFont]=useState<"small"|"normal"|"large">("normal");
 const [image,setImage]=useState<{src:string;alt:string}|null>(null);
 const [zoom,setZoom]=useState(100);
 const [online,setOnline]=useState(true);
 const [submitting,setSubmitting]=useState(false);
 const [launching,setLaunching]=useState(false);
 const [saveStatus,setSaveStatus]=useState<"idle"|"pending"|"saved">("idle");
 const [testTitle,setTestTitle]=useState("Practice test");
 const [duration,setDuration]=useState<number|null>(null);
 const finishLock=useRef(false),beginLock=useRef(false),exitLock=useRef(false),autoTried=useRef(false),navLock=useRef(false);
 const flushLock=useRef<Promise<boolean>|null>(null);
 const contentRef=useRef<HTMLDivElement>(null);
 const allowUnload=useRef(false);
 const pendingSaves=useRef(new Map<string,{value:any;flag:boolean}>());
 const saveTimers=useRef(new Map<string,ReturnType<typeof setTimeout>>());
 const testId=params?.get("test")||"",attemptId=params?.get("attempt")||"";
 const bookmarkFeedback=useBookmarkFeedback(studentId&&attemptId?studentId+":"+attemptId:"",true);
 // Observed foreground question visits; kept separate from answer saving and the exam clock.
 const timingQueue=useRef<TimingSegment[]>([]);
 const timingFlight=useRef<Promise<void>|null>(null);
 const timingUnavailable=useRef(false);
 const closeTimingRef=useRef<()=>void>(()=>{});
 const flushTiming=useCallback(()=>{
  if(!db||!attemptId||timingUnavailable.current)return Promise.resolve();
  if(timingFlight.current)return timingFlight.current;
  if(!timingQueue.current.length)return Promise.resolve();
  const run=async()=>{
   const batch=timingQueue.current.slice(0,100);
   try{
    const {error}=await db.rpc("student_record_attempt_timing",{p_attempt_id:attemptId,p_segments:batch});
    if(error){
     if(error.code==="PGRST202"||error.code==="42883"){timingUnavailable.current=true;timingQueue.current=[];}
     return;
    }
    const sent=new Set(batch.map(s=>s.segment_id));timingQueue.current=timingQueue.current.filter(s=>!sent.has(s.segment_id));
   }catch{/* Timing is best effort; never block answers. Retry at the next checkpoint. */}
  };
  const task=run();timingFlight.current=task;void task.finally(()=>{if(timingFlight.current===task)timingFlight.current=null;});return task;
 },[db,attemptId]);
 const flushTimingBeforeSubmit=useCallback(async()=>{
  closeTimingRef.current();
  // Bound telemetry wait; scoring and submission remain independent.
  const drain=async()=>{await flushTiming();if(timingQueue.current.length&&!timingUnavailable.current)await flushTiming();};
  let timeout:ReturnType<typeof setTimeout>|undefined;
  try{await Promise.race([drain(),new Promise<void>(resolve=>{timeout=setTimeout(resolve,1600);})]);}finally{if(timeout)clearTimeout(timeout);}
 },[flushTiming]);
 const trackedQuestionId=questions[current]?.id;
 useEffect(()=>{
  if(!trackedQuestionId||!testStarted||loading||submitted||submitting||(!expiresAt&&!untimed)||!attemptId)return;
  let start:{wall:number;mono:number}|null=null;
  const expiry=expiresAt?Date.parse(expiresAt):Number.MAX_SAFE_INTEGER;
  if(!Number.isFinite(expiry))return;
  const open=()=>{if(!start&&document.visibilityState==="visible"&&Date.now()<expiry&&!finishLock.current&&!exitLock.current&&!timingUnavailable.current)start={wall:Date.now(),mono:performance.now()};};
  const close=()=>{
   if(!start)return;
   const elapsed=Math.max(0,Math.min(60000,performance.now()-start.mono));
   const end=Math.floor(Math.min(expiry,start.wall+elapsed));
   if(end>start.wall&&timingQueue.current.length<1500&&!timingUnavailable.current){
    timingQueue.current.push({segment_id:crypto.randomUUID(),test_question_id:trackedQuestionId,started_ms:start.wall,ended_ms:end});
   }
   start=null;
  };
  closeTimingRef.current=close;
  const checkpoint=()=>{close();open();void flushTiming();};
  const visible=()=>{close();if(document.visibilityState==="visible")open();void flushTiming();};
  const pagehide=()=>{close();void flushTiming();};
  open();
  const interval=window.setInterval(checkpoint,12000);
  document.addEventListener("visibilitychange",visible);
  window.addEventListener("pagehide",pagehide);
  window.addEventListener("online",checkpoint);
  return()=>{window.clearInterval(interval);document.removeEventListener("visibilitychange",visible);window.removeEventListener("pagehide",pagehide);window.removeEventListener("online",checkpoint);close();closeTimingRef.current=()=>{};void flushTiming();};
 },[trackedQuestionId,testStarted,loading,submitted,submitting,expiresAt,attemptId,flushTiming,untimed]);
 const fmt=(n:number)=>String(Math.floor(n/3600)).padStart(2,"0")+":"+String(Math.floor(n%3600/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");

 useEffect(()=>{if(!db||!params)return;let live=true;void(async()=>{
  const {data:auth,error:authError}=await db.auth.getUser();
  if(authError){setError("Could not verify your sign-in. Please retry.");setLoading(false);return;}
  if(!auth.user){router.replace("/login");return;}
  if(live){setStudentId(auth.user.id);}
  if(!testId||!attemptId){setError("Your practice attempt is missing. Return to the test builder.");setLoading(false);return;}
  const {data:info,error:infoError}=await db.rpc("student_attempt_start_info",{p_attempt_id:attemptId});
  if(infoError||!info||info.test_id!==testId){if(live){setError(infoError?.message||"Attempt does not match this test.");setLoading(false)}return;}
  if(info.status!=="in_progress"){allowUnload.current=true;router.replace("/practice/result?"+new URLSearchParams({attempt:attemptId}));return;}
  if(live){setTestTitle(info.title||"Practice test");setTotalQuestions(Number(info.question_count)||0);setSavedTotal(Number(info.total_marks)||0);setDuration(Number(info.duration_seconds)>0?Math.ceil(Number(info.duration_seconds)/60):null);setClock(info.exam_clock);}
  if(!info.timer_started_at){if(live){setTestStarted(false);setLoading(false)}return;}
  if(info.exam_clock?.remaining_seconds!==null&&Number(info.exam_clock?.remaining_seconds)<=0){const {error}=await db.rpc("student_submit_practice_test",{p_attempt_id:attemptId});if(error)throw error;allowUnload.current=true;router.replace("/practice/result?"+new URLSearchParams({attempt:attemptId}));return;}
  const {data:attemptData,error:attemptError}=await db.rpc("student_get_attempt_questions",{p_attempt_id:attemptId});
  if(attemptError||!attemptData){setError(attemptError?.message||"This practice attempt is no longer available.");setLoading(false);return;}
  const receivedAt=performance.now();const payload=attemptData as any;
  if(payload.status!=="in_progress"){setError("This practice attempt is no longer active.");setLoading(false);return;}
  const built=(Array.isArray(payload.questions)?payload.questions:[]).map((row:any)=>({
    id:row.id,questionId:row.question_id,type:row.question_type,prompt:row.prompt||{},
    stimulus:row.stimulus,groupId:row.stimulus_group_id||null,groupOrder:row.stimulus_group_order||null,options:Array.isArray(row.options)?row.options:[],
    marks:Number(row.marks??2),negative:Number(row.negative_marks||0),responseId:row.id
  })) as Q[];
  const assetRefs=built.flatMap((q:any)=>[...(q.prompt?.assets||[]),...(q.stimulus?.assets||[]),...(q.options||[]).flatMap((o:any)=>o.assets||[])]);
  const assetPaths=Array.from(new Set(assetRefs.filter((a:any)=>a?.storage_path).map((a:any)=>String(a.storage_path))));
  const signedEntries=await Promise.all(assetPaths.map(async(path)=>{const {data}=await db.storage.from("Question Image").createSignedUrl(path,25200);return data?.signedUrl?[path,data.signedUrl] as const:null;}));
  const signedMap:Record<string,string>={};signedEntries.forEach(entry=>{if(entry)signedMap[entry[0]]=entry[1];});
  const {data:bookmarkRows,error:bookmarkError}=await db.from("bookmarks").select("question_id").eq("student_id",auth.user.id).in("question_id",built.map((q:any)=>q.questionId));
  if(bookmarkError&&live)setError("Bookmarks are temporarily unavailable.");
  const answerState:Record<string,any>={},reviewState:string[]=[];
  (payload.questions||[]).forEach((r:any)=>{if(r.response!==null)answerState[r.id]=r.response;if(r.is_marked_for_review)reviewState.push(r.id);});
  const rc=payload.exam_clock as RuleClock;const expiry=Math.max(0,Number(rc.remaining_seconds)||0);const windowTime=Math.max(0,Number(rc.window_remaining_seconds??rc.remaining_seconds)||0);
  if(live){setTestTitle(typeof payload.title==="string"&&payload.title.trim()?payload.title:typeof payload.test_title==="string"&&payload.test_title.trim()?payload.test_title:"Practice test");const secondsTotal=Number(payload.duration_seconds);setDuration(Number.isFinite(secondsTotal)&&secondsTotal>0?Math.ceil(secondsTotal/60):null);setQuestions(built);setAssetUrls(signedMap);setAnswers(answerState);setReview(reviewState);setVisited([0,...built.map((item:any,index:number)=>({item,index})).filter(({item,index}:any)=>hasResponse(answerState[item.id])||reviewState.includes(item.id)).map(({index}:any)=>index)]);setBookmarked((bookmarkRows||[]).map((b:any)=>b.question_id));setExpiresAt(rc.window_ends_at||payload.expires_at||null);setClock(rc);clockBase.current={at:receivedAt,overall:expiry,window:windowTime};const elapsed=(performance.now()-receivedAt)/1000;setOverallSeconds(Math.max(0,Math.ceil(expiry-elapsed)));setSeconds(Math.max(0,Math.ceil(windowTime-elapsed)));setCurrent(0);setTestStarted(Boolean(payload.timer_started_at));setLoading(false);setBoundary(false);sectionChange.current=false;if(!built.length)setError("No questions were found in this practice attempt.");}
 })().catch(()=>{if(live){setError("Could not load your test. Please try again.");setLoading(false);}});return()=>{live=false;};},[db,router,params,testId,attemptId,refresh]);

 const persist=useCallback(async(id:string,value:any,flag:boolean)=>{
  if(!db||!attemptId)return false;
  try{const {error}=await db.rpc("student_save_practice_response",{p_attempt_id:attemptId,p_test_question_id:id,p_response:value??null,p_marked_for_review:flag});
   if(error)throw error;return true;
  }catch{setSaveError("Your response could not be saved. Check your connection and retry.");return false;}
 },[db,attemptId]);
 const flushPending=useCallback(()=>{
  if(flushLock.current)return flushLock.current;
  const run=async()=>{
   setSaving(true);
   try{
    for(const timer of saveTimers.current.values())clearTimeout(timer);
    saveTimers.current.clear();
    while(pendingSaves.current.size){
     const entries=Array.from(pendingSaves.current.entries());
     for(const [id,item] of entries){
      if(!await persist(id,item.value,item.flag))return false;
      if(pendingSaves.current.get(id)===item)pendingSaves.current.delete(id);
     }
    }
    setSaveError("");setSaveStatus("saved");return true;
   }finally{setSaving(false);}
  };
  const task=run();flushLock.current=task;void task.finally(()=>{if(flushLock.current===task)flushLock.current=null;});return task;
 },[persist]);
 const queueSave=(id:string,value:any,flag:boolean)=>{
  pendingSaves.current.set(id,{value,flag});setSaveStatus("pending");
  const oldTimer=saveTimers.current.get(id);if(oldTimer)clearTimeout(oldTimer);
  saveTimers.current.set(id,setTimeout(()=>{void flushPending();},400));
 };
 const updateAnswer=(id:string,value:any)=>{
  if(finishLock.current||exitLock.current||(!untimed&&seconds<=0)||boundary)return false;
  const normalized=Array.isArray(value)&&!value.length?null:value;
  setAnswers(old=>({...old,[id]:normalized}));queueSave(id,normalized,review.includes(id));return true;
 };
 const toggleReview=(id:string)=>{
  if(finishLock.current||exitLock.current||(!untimed&&seconds<=0)||boundary)return;
  const next=!review.includes(id);setReview(old=>next?[...old,id]:old.filter(x=>x!==id));
  queueSave(id,answers[id]??null,next);
 };
 const toggleBookmark=async(questionId:string)=>{
  if(!db||!studentId||finishLock.current||exitLock.current)return;
  await bookmarkFeedback.run({id:questionId,next:!bookmarked.includes(questionId),persist:async(saved)=>{
   const result=saved?await db.from("bookmarks").insert({student_id:studentId,question_id:questionId}):await db.from("bookmarks").delete().eq("student_id",studentId).eq("question_id",questionId);
   if(result.error)throw result.error;
  },commit:(saved)=>setBookmarked(old=>saved?[...new Set([...old,questionId])]:old.filter(x=>x!==questionId)),haptic:()=>countdownHaptic(15)});
 };
 const exitAttempt=async()=>{
  if(exitLock.current||finishLock.current)return;
  exitLock.current=true;setSubmitting(true);
  try{
   if(!await flushPending())return;
   if(db&&attemptId){const {error}=await db.rpc("student_abandon_practice_attempt",{p_attempt_id:attemptId});if(error)throw error;}
   allowUnload.current=true;router.replace("/practice");
  }catch{setError("Could not safely exit this attempt. Please retry.");}finally{exitLock.current=false;setSubmitting(false);}
 };
 const backToPrevious=async()=>{await exitAttempt();};
 const finish=useCallback(async()=>{
  if(!db||!attemptId||finishLock.current||exitLock.current)return;
  finishLock.current=true;closeTimingRef.current();setSubmitting(true);setConfirm(false);setShowPalette(false);setShowExitConfirm(false);setError("");
  try{
   if(!await flushPending()){if(untimed||overallSeconds>0){setError("Submission paused because some answers could not be saved. Retry saving and submitting.");return;}pendingSaves.current.clear();}
   await flushTimingBeforeSubmit();
   const {error}=await db.rpc("student_submit_practice_test",{p_attempt_id:attemptId});
   if(error)throw error;
   allowUnload.current=true;setSubmitted(true);router.replace("/practice/result?"+new URLSearchParams({attempt:attemptId}).toString());
  }catch{setError("Submission could not be confirmed. Please retry.");}finally{finishLock.current=false;setSubmitting(false);}
 },[db,attemptId,router,flushPending,flushTimingBeforeSubmit,untimed,overallSeconds]);
 useEffect(()=>{
  if(launchCountdown===null)return;
  if(launchCountdown<=0){
    if(beginLock.current)return;
    beginLock.current=true;setLaunching(true);setLaunchCountdown(null);
    void (async()=>{
      if(!db||!attemptId){setError("Could not start the test. Please reload.");return;}
      const {data,error}=await db.rpc("student_begin_attempt",{p_attempt_id:attemptId});
      if(error||!data){setError(error?.message||"Could not start the timer.");return;}
      countdownHaptic([35,45,50]);
      setLoading(true);setRefresh(v=>v+1);
    })().catch(()=>setError("Could not start your test. Retry.")).finally(()=>{beginLock.current=false;setLaunching(false);});
    return;
  }
  const timer=window.setTimeout(()=>setLaunchCountdown(value=>value===null?null:value-1),1000);
  return()=>window.clearTimeout(timer);
 },[launchCountdown,countdownHaptic]);
 useEffect(()=>{
  if(loading||!testStarted||submitted||untimed||!clockBase.current)return;
  const sync=()=>{const c=clockBase.current;if(!c)return;const elapsed=(performance.now()-c.at)/1000;setSeconds(Math.max(0,Math.ceil(c.window-elapsed)));setOverallSeconds(Math.max(0,Math.ceil(c.overall-elapsed)));};
  sync();const tick=window.setInterval(sync,250);const visible=()=>{if(document.visibilityState==="visible")sync()};document.addEventListener("visibilitychange",visible);return()=>{window.clearInterval(tick);document.removeEventListener("visibilitychange",visible)};
 },[loading,testStarted,submitted,untimed,clock]);
 useEffect(()=>{if(!db||!attemptId||!testStarted||loading||submitted||untimed||boundary)return;let active=true;const sync=async()=>{try{const {data,error}=await db.rpc("student_get_exam_rule_clock",{p_attempt_id:attemptId});if(!active||error||!data)return;const rc=data as RuleClock;const all=Math.max(0,Number(rc.remaining_seconds)||0),win=Math.max(0,Number(rc.window_remaining_seconds??rc.remaining_seconds)||0);if(sectional&&rc.active_key!==clock?.active_key){setSeconds(0);return;}clockBase.current={at:performance.now(),overall:all,window:win};setSeconds(win);setOverallSeconds(all);}catch{}};const tick=window.setInterval(()=>void sync(),15000);window.addEventListener("online",sync);document.addEventListener("visibilitychange",sync);return()=>{active=false;clearInterval(tick);window.removeEventListener("online",sync);document.removeEventListener("visibilitychange",sync)}},[db,attemptId,testStarted,loading,submitted,untimed,boundary,sectional,clock?.active_key]);
 useEffect(()=>{if(loading||!testStarted||submitted||untimed||seconds>0||boundary)return;if(sectional&&overallSeconds>0){if(sectionChange.current)return;sectionChange.current=true;setBoundary(true);setConfirm(false);setShowPalette(false);setImage(null);closeTimingRef.current();void(async()=>{const ok=await flushPending();if(!ok){pendingSaves.current.clear();setSaveError("Section time ended. Unsaved answers could not be recorded.");}setQuestions([]);setLoading(true);setRefresh(v=>v+1)})();}else if(!autoTried.current){autoTried.current=true;void finish()}},[loading,testStarted,submitted,untimed,seconds,overallSeconds,sectional,boundary,flushPending,finish]);
 useEffect(()=>()=>{for(const timer of saveTimers.current.values())clearTimeout(timer);},[]);
 useEffect(()=>{
  if(loading||!testStarted||submitted)return;
  const onBeforeUnload=(event:BeforeUnloadEvent)=>{if(allowUnload.current)return;event.preventDefault();event.returnValue="Your test is still in progress.";};
  window.addEventListener("beforeunload",onBeforeUnload);
  return()=>window.removeEventListener("beforeunload",onBeforeUnload);
 },[loading,testStarted,submitted]);
 useEffect(()=>{
  if(loading||!testStarted||submitted)return;
  window.history.pushState({mmTestSession:true},"",window.location.href);
  const onPopState=()=>{window.history.pushState({mmTestSession:true},"",window.location.href);setShowExitConfirm(true);};
  window.addEventListener("popstate",onPopState);
  return()=>window.removeEventListener("popstate",onPopState);
 },[loading,testStarted,submitted]);
 useEffect(()=>{
  if(!confirm&&!showExitConfirm)return;
  const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
  const dialog=document.querySelector<HTMLElement>(confirm?".ps2-finish-dialog":".ps2-dialog");
  const onKey=(event:KeyboardEvent)=>{
   if(event.key==="Escape"){event.preventDefault();setConfirm(false);setShowExitConfirm(false);return;}
   if(event.key!=="Tab"||!dialog)return;
   const controls=Array.from(dialog.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
   if(!controls.length)return;
   const first=controls[0],last=controls[controls.length-1];
   if(event.shiftKey&&(document.activeElement===first||!dialog.contains(document.activeElement))){event.preventDefault();last.focus();}
   else if(!event.shiftKey&&(document.activeElement===last||!dialog.contains(document.activeElement))){event.preventDefault();first.focus();}
  };
  document.addEventListener("keydown",onKey);
  (dialog?.querySelector<HTMLButtonElement>("[data-continue-test]")||dialog?.querySelector<HTMLButtonElement>("button"))?.focus();
  return()=>{document.removeEventListener("keydown",onKey);if(previous?.isConnected&&!finishLock.current&&!exitLock.current)previous.focus({preventScroll:true});};
 },[confirm,showExitConfirm]);
 const goTo=async(index:number)=>{
  if(navLock.current||finishLock.current||exitLock.current||(!untimed&&seconds<=0)||boundary)return;
  navLock.current=true;
  try{if(await flushPending()){setCurrent(Math.max(0,Math.min(questions.length-1,index)));setShowPalette(false);}}finally{navLock.current=false;}
 };
 useEffect(()=>{setVisited(old=>old.includes(current)?old:[...old,current]);contentRef.current?.scrollTo({top:0});},[current]);
 useEffect(()=>{const sync=()=>setOnline(navigator.onLine);sync();window.addEventListener("online",sync);window.addEventListener("offline",sync);return()=>{window.removeEventListener("online",sync);window.removeEventListener("offline",sync)}},[]);
 useEffect(()=>{if(online&&pendingSaves.current.size&&!submitting)void flushPending();},[online,flushPending,submitting]);
 const q=questions[current];
 const stem=String(q?.prompt?.stem?.text||q?.prompt?.text||q?.prompt?.stem||"Question content unavailable");
 const answered=questions.filter(item=>hasResponse(answers[item.id])).length;
 const skippedCount=questions.filter((item,index)=>visited.includes(index)&&!hasResponse(answers[item.id])).length;
 const notVisitedCount=questions.filter((item,index)=>!visited.includes(index)&&!hasResponse(answers[item.id])).length;
 const reviewCount=questions.filter(item=>review.includes(item.id)).length;
 const options=useMemo(()=>q?.options||[],[q]);
 const optionId=(o:Option,i:number)=>String(o.id??o.value??i);
 const optionText=(o:Option)=>String(o.text??o.label??o.value??"");
 const isChoice=["single_choice","assertion_reason"].includes(q?.type)||(q?.type==="passage"&&options.length>0);
 const isMulti=q?.type==="multiple_choice";
 const locked=submitting||boundary||(!untimed&&seconds<=0);
 const value=q?answers[q.id]:null;
 useEffect(()=>{setSelectionPulse(null)},[q?.id]);
 const selectAnswer=(id:string,next:any,option:string,selected:boolean)=>{
  const previous=answers[id]??null;
  if(!updateAnswer(id,next))return;
  const normalized=Array.isArray(next)&&next.length===0?null:next;
  if(JSON.stringify(previous)===JSON.stringify(normalized))return;
  setSelectionPulse(selected?{question:id,option}:null);
  countdownHaptic(15);
 };
 const choose=(o:Option,i:number)=>{
  if(!q||locked)return;
  const id=optionId(o,i);
  if(isMulti){const next=Array.isArray(value)?value.slice():[];const selected=!next.includes(id);selectAnswer(q.id,selected?[...next,id]:next.filter(x=>x!==id),id,selected);}else selectAnswer(q.id,id,id,true);
 };
 useEffect(()=>{
  const onKey=(event:KeyboardEvent)=>{
   if(event.key==="Escape"){setShowPalette(false);setImage(null);return;}
   if(!window.matchMedia("(hover:hover) and (pointer:fine)").matches||!testStarted||loading||locked||confirm||showExitConfirm||showPalette||image||event.ctrlKey||event.metaKey||event.altKey||event.repeat)return;
   const target=event.target;if(target instanceof HTMLElement&&(target.isContentEditable||/INPUT|TEXTAREA|SELECT|BUTTON/.test(target.tagName)))return;
   if(/^[1-4]$/.test(event.key)&&(isChoice||isMulti)&&options[Number(event.key)-1]){event.preventDefault();choose(options[Number(event.key)-1],Number(event.key)-1);}
   else if(event.key==="ArrowRight"&&current<questions.length-1){event.preventDefault();void goTo(current+1);}
   else if(event.key==="ArrowLeft"&&current>0){event.preventDefault();void goTo(current-1);}
  };window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey);
 });
 const renderAssets=(assets:any[],interactive=true)=>Array.isArray(assets)&&assets.length>0?<div className="ps2-assets">{assets.map((asset:any,index:number)=>{const src=asset?.storage_path?assetUrls[asset.storage_path]:"";const alt=asset.alt_text||"Question image";return src?<div key={asset.storage_path||index}><img src={src} alt={alt}/>{interactive&&<button type="button" className="ps2-image-action" onClick={()=>{setImage({src,alt});setZoom(100)}}><ZoomIn size={16}/> View image</button>}</div>:<small key={index}>Image unavailable</small>;})}</div>:null;
 const openSubmit=()=>{if(!locked){setShowPalette(false);setConfirm(true);}};
 const next=()=>current===questions.length-1?sectional&&overallSeconds>seconds+1?void flushPending():openSubmit():void goTo(current+1);
 const paletteCounts={answered:questions.filter(item=>hasResponse(answers[item.id])&&!review.includes(item.id)).length,unanswered:questions.filter((item,i)=>visited.includes(i)&&!hasResponse(answers[item.id])&&!review.includes(item.id)).length,review:reviewCount,unvisited:questions.filter((item,i)=>!visited.includes(i)&&!hasResponse(answers[item.id])&&!review.includes(item.id)).length};
 const statusFor=(item:Q,index:number)=>review.includes(item.id)?"review":hasResponse(answers[item.id])?"answered":visited.includes(index)?"unanswered":"unvisited";
 const totalMarks=questions.reduce((sum,item)=>sum+item.marks,0);
 if(loading)return <TestSessionLoading/>;
 if(!testStarted&&totalQuestions>0&&!submitted)return <main className="ps2-ready ps2-luxury"><div className="ps2-ready-card">
  <div className="ps2-ready-brand"><BrandLogo tone="light" size="wide"/></div>
  <span className="ps2-ready-label">YOUR TEST IS READY</span>
  <h1>{launching?"Starting your test…":"A moment to focus."}</h1>
  {(launchCountdown!==null||launching)&&<div className="ps2-count-stage" role="status" aria-live="polite" aria-atomic="true">
   <svg className="ps2-count-ring" viewBox="0 0 240 240" aria-hidden="true">
    <defs><radialGradient id="ps2-c4-face"><stop stopColor="#fff"/><stop offset="1" stopColor="#e9e5ff"/></radialGradient><linearGradient id="ps2-c4-arc" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#4f46e5"/><stop offset="1" stopColor="#a8a0ff"/></linearGradient></defs>
    <circle cx="120" cy="120" r="115" fill="none" stroke="#e4dfff"/>
    <circle cx="120" cy="120" r="91" fill="url(#ps2-c4-face)" stroke="#fff" strokeWidth="5"/>
    <circle cx="120" cy="120" r="106" fill="none" stroke="#e3dfff" strokeWidth="4"/>
    <circle className="ps2-count-arc" cx="120" cy="120" r="106" pathLength="100" fill="none" stroke="url(#ps2-c4-arc)" strokeWidth="4" strokeDasharray="100" strokeDashoffset={100-20*Math.max(0,Math.min(5,launchCountdown??0))} transform="rotate(-90 120 120)"/>
   </svg>
   <div className="ps2-count-face"><div key={launching?"starting":launchCountdown} className="ps2-count-digit" data-starting={launching||launchCountdown===0}>{launching||launchCountdown===0?"Starting":launchCountdown}</div>{!launching&&launchCountdown!==0&&<span className="ps2-count-unit">SECONDS</span>}</div>
  </div>}
  <div className="ps2-ready-stats"><div><Grid3X3 size={17} aria-hidden="true"/><strong>{totalQuestions}</strong><small>Questions</small></div><div><Clock size={17} aria-hidden="true"/><strong>{untimed?"Untimed":duration??"—"}</strong><small>{untimed?"Practice":"Minutes"}</small></div><div><Flag size={17} aria-hidden="true"/><strong>{savedTotal}</strong><small>Marks</small></div></div>
  <div className="ps2-ready-end"><strong>Ready when it counts.</strong><p className="ps2-ready-note">Your timer begins after the countdown. Answers are saved as you progress.</p></div>
  {error&&<p role="alert">{error}</p>}
  {launchCountdown===null&&!launching&&<>
   {hapticSupported&&<button type="button" className="ps2-haptic-toggle" aria-pressed={hapticEnabled} aria-label="Countdown and answer selection haptic feedback" onClick={toggleCountdownHaptics}>Haptic feedback: {hapticEnabled?"On":"Off"}</button>}
   <div className="ps2-launch-actions"><button type="button" className="ps2-primary" disabled={submitting} onClick={()=>{setError("");lastHapticCount.current=null;setLaunchCountdown(5)}}>Start test <ArrowRight size={17}/></button><button className="ps2-outline" type="button" disabled={submitting} onClick={()=>void backToPrevious()}><ArrowLeft size={16}/> Go back</button></div>
  </>}
 </div></main>;
 if(error&&!questions.length)return <main className="ps2-ready"><div className="ps2-ready-card"><BrandLogo tone="dark" size="wide"/><h1>Unable to load test</h1><p role="alert">{error}</p><button className="ps2-primary" onClick={()=>{setError("");setLoading(true);setRefresh(v=>v+1)}}>Retry loading</button><button className="ps2-outline" onClick={()=>router.replace("/practice")}>Practice Centre</button></div></main>;
 if(submitted)return <main className="ps2-ready"><div className="ps2-ready-card" role="status"><BrandLogo tone="dark" size="wide"/><h1>Test submitted</h1><p>Opening your result…</p><button className="ps2-primary" onClick={()=>router.replace("/practice/result?"+new URLSearchParams({attempt:attemptId}))}>View result</button></div></main>;
 if(!q)return null;
 return <main className="ps2-shell" data-font={font}>
  {bookmarkFeedback.view}
  <header className="ps2-header"><div className="ps2-brand"><BrandLogo size="nav" responsiveCompact/></div><div className="ps2-title"><strong>{testTitle}</strong>{testTitle.toLowerCase()!=="practice test"&&<small>Practice test</small>}</div><div className="ps2-head-actions"><div className="ps2-timer" data-tone={untimed?"normal":seconds<=60?"danger":seconds<=300?"warn":"normal"} aria-label={"Time remaining "+fmt(seconds)}><Clock size={19} aria-hidden="true"/><div><small>{untimed?"UNTIMED":sectional?"SECTION TIME":"TIME LEFT"}</small><strong>{untimed?"No timer":fmt(seconds)}</strong></div></div><button type="button" className="ps2-outline ps2-exit" disabled={locked} aria-label="Exit test" onClick={()=>setShowExitConfirm(true)}><LogOut size={17}/><span className="ps2-exit-text">Exit test</span></button></div></header>
  <div className="ps2-progress" role="progressbar" aria-label="Questions answered" aria-valuemin={0} aria-valuemax={questions.length} aria-valuenow={answered}><span style={{width:(answered/questions.length*100)+"%"}}/></div>
  <div className="ps2-body"><section className="ps2-main" aria-label="Current question">
   <div className="ps2-meta"><div className="ps2-meta-copy"><strong>{sectional?"Section question":"Question"} {current+1} of {questions.length}</strong>{(isMulti||q.groupOrder||(!isChoice&&q.type!=="true_false"))&&<small>{isMulti?"Select all applicable options":isChoice?"Passage question "+q.groupOrder:q.type.replaceAll("_"," ")}</small>}</div><div className="ps2-meta-tools"><button type="button" className="ps2-icon" data-mb-bookmark data-mb-pop={bookmarkFeedback.pop===q.questionId} aria-busy={bookmarkFeedback.pending===q.questionId} data-active={bookmarked.includes(q.questionId)} aria-label={bookmarked.includes(q.questionId)?"Remove bookmark":"Bookmark question"} aria-pressed={bookmarked.includes(q.questionId)} disabled={locked||!!bookmarkFeedback.pending} onClick={()=>void toggleBookmark(q.questionId)}><Bookmark size={19}/></button><button type="button" className="ps2-icon" aria-label={"Change font size, current "+font} title="Change font size" onClick={()=>setFont(v=>v==="normal"?"large":v==="large"?"small":"normal")}>A{font==="large"?"+":font==="small"?"−":""}</button><QuestionReportButton key={q.id} attemptId={attemptId} questionId={q.id} position={current+1} disabled={locked||!online} className="ps2-icon" compact duringTest/></div></div>
   <div className="ps2-content" ref={contentRef}>
    {!online&&<div className="ps2-alert" role="status">You are offline. Your timer continues. Reconnect to save pending answers.</div>}
    {(saveError||error)&&<div className="ps2-alert" role="alert">{saveError||error}{saveError&&<div><button type="button" className="ps2-outline" disabled={saving||submitting} onClick={()=>void flushPending()}>Retry save</button></div>}</div>}
    {!untimed&&seconds<=0&&<div className="ps2-alert" role="status">{sectional&&overallSeconds>0?"Section ended. Loading the next section…":"Time is up."} {submitting?"Submitting your test…":"No further answers can be changed."}{!submitting&&(!sectional||overallSeconds<=0)&&<div><button type="button" className="ps2-primary" onClick={()=>void finish()}>Retry submission</button></div>}</div>}
    {q.stimulus&&!parseInlineStimulusTable(stem,String(q.stimulus?.text||q.stimulus?.content||""),q.prompt?.studio_format)&&<details className="ps2-stimulus" key={q.id+"-passage"} open><summary>Passage / case</summary><MatchingQuestionText text={String(q.stimulus?.text||q.stimulus?.content||"")} format={q.prompt?.studio_format}/>{renderAssets(q.stimulus?.assets)}</details>}
    {renderAssets(q.prompt?.assets)}<MatchingQuestionText text={stem} stimulusText={String(q.stimulus?.text||q.stimulus?.content||"")} format={q.prompt?.studio_format} as="h1"/>{parseInlineStimulusTable(stem,String(q.stimulus?.text||q.stimulus?.content||""),q.prompt?.studio_format)&&renderAssets(q.stimulus?.assets)}
    {isChoice||isMulti?<div className="ps2-options" role="group" aria-label="Answer choices">{options.map((o,i)=>{const id=optionId(o,i),active=isMulti?Array.isArray(value)&&value.includes(id):value===id;const assets=Array.isArray(o.assets)?o.assets:[];return <div key={id}><button type="button" className="ps2-option" disabled={locked} aria-pressed={active} onClick={()=>choose(o,i)}><span className="ps2-letter">{String.fromCharCode(65+i)}</span><span className="ps2-option-copy">{optionText(o)}{renderAssets(assets,false)}</span><span className="ps2-selection-indicator" aria-hidden="true" data-pop={active&&selectionPulse?.question===q.id&&selectionPulse?.option===id}>{active&&<Check className="ps2-option-check" size={13} strokeWidth={2.7}/>}</span></button>{assets.map((asset:any,n:number)=>{const src=asset?.storage_path?assetUrls[asset.storage_path]:"";return src?<button type="button" key={n} className="ps2-image-action" onClick={()=>{setImage({src,alt:asset.alt_text||"Option image"});setZoom(100)}}><ZoomIn size={15}/> View option image</button>:null})}</div>})}</div>:q.type==="true_false"?<div className="ps2-options">{[true,false].map(v=><button key={String(v)} type="button" className="ps2-option" disabled={locked} aria-pressed={value===v} onClick={()=>selectAnswer(q.id,v,String(v),true)}><span className="ps2-letter">{v?"T":"F"}</span><span className="ps2-option-copy">{v?"True":"False"}</span><span className="ps2-selection-indicator" aria-hidden="true" data-pop={value===v&&selectionPulse?.question===q.id&&selectionPulse?.option===String(v)}>{value===v&&<Check className="ps2-option-check" size={13} strokeWidth={2.7}/>}</span></button>)}</div>:q.type==="numerical"||q.type==="short_answer"?<label className="ps2-answer-field">{q.type==="numerical"?"Enter your numerical answer":"Enter your answer"}<input disabled={locked} value={String(value??"")} inputMode={q.type==="numerical"?"decimal":"text"} onChange={e=>updateAnswer(q.id,e.target.value)} placeholder="Type your answer here"/></label>:<label className="ps2-answer-field">{q.type==="matching"?'Enter matching pairs as JSON, e.g. {"A":"1","B":"2"}.':q.type==="ordering"?'Enter the sequence as a JSON array, e.g. ["A","C","B"].':"Enter your structured response."}<textarea rows={5} disabled={locked} value={typeof value==="string"?value:value?JSON.stringify(value,null,2):""} onChange={e=>updateAnswer(q.id,e.target.value)}/></label>}
   </div>
    <div className="ps2-tools"><div className="ps2-tools-left"><button type="button" className="ps2-clear" disabled={locked||!hasResponse(value)} onClick={()=>{if(updateAnswer(q.id,null))setSelectionPulse(null)}}>Clear</button><button type="button" className="ps2-review" disabled={locked} aria-pressed={review.includes(q.id)} onClick={()=>toggleReview(q.id)}><Flag size={16}/>{review.includes(q.id)?"Marked":"Review"}</button></div><span className="ps2-save" role="status" data-state={saveError?"error":saveStatus}>{saveError?"Save failed":saving||saveStatus==="pending"?"Saving…":saveStatus==="saved"?"✓ Saved":""}</span></div>
  </section>
  <button className="ps2-shade" type="button" data-open={showPalette} aria-label="Close question palette" onClick={()=>setShowPalette(false)}/>
  <aside className="ps2-palette" data-open={showPalette} aria-label="Question palette"><div className="ps2-palette-head"><h2>Question palette</h2><button type="button" className="ps2-outline ps2-palette-close" aria-label="Close palette" onClick={()=>setShowPalette(false)}><X size={20}/></button></div><div className="ps2-legend">{([{state:"answered",label:"Answered"},{state:"unanswered",label:"Not answered"},{state:"review",label:"For review"},{state:"unvisited",label:"Not visited"}] as const).map(item=><span key={item.state}><i className="ps2-dot" data-state={item.state}/>{item.label}<b>{paletteCounts[item.state]}</b></span>)}</div><div className="ps2-grid">{questions.map((item,i)=><button type="button" key={item.id} disabled={locked} data-state={statusFor(item,i)} aria-current={current===i} aria-label={"Question "+(i+1)+", "+statusFor(item,i)+(review.includes(item.id)&&hasResponse(answers[item.id])?", answered":"")} onClick={()=>void goTo(i)}>{i+1}{review.includes(item.id)&&hasResponse(answers[item.id])&&<span className="ps2-review-dot"/>}</button>)}</div><div className="ps2-palette-foot"><button type="button" className="ps2-submit" disabled={locked} onClick={openSubmit}>Submit test</button></div></aside></div>
  <footer className="ps2-footer"><div className="ps2-footer-inner"><button type="button" className="ps2-outline ps2-prev" aria-label="Previous question" disabled={locked||current===0} onClick={()=>void goTo(current-1)}><ArrowLeft size={18}/><span className="ps2-prev-text">Previous</span></button><span className="ps2-footer-center">{answered} / {questions.length} answered</span><button type="button" className="ps2-outline ps2-open-palette" aria-label="Open question palette" aria-expanded={showPalette} onClick={()=>setShowPalette(v=>!v)}><Grid3X3 size={17}/>{current+1}/{questions.length}</button><button type="button" className="ps2-primary" disabled={locked||!!saveError} onClick={next}>{submitting?"Submitting…":current===questions.length-1?(sectional&&overallSeconds>seconds+1?"Save section":"Submit test"):"Save & Next"}<ArrowRight size={17}/></button></div></footer>
  {showExitConfirm&&<div className="ps2-overlay"><div className="ps2-dialog" role="dialog" aria-modal="true" aria-labelledby="ps2-exit-title"><h2 id="ps2-exit-title">Exit this test?</h2><p>Your current attempt will be abandoned. You cannot resume it.</p><div className="ps2-dialog-actions"><button type="button" className="ps2-outline" onClick={()=>setShowExitConfirm(false)}>Continue test</button><button type="button" className="ps2-submit" disabled={submitting} onClick={()=>{setShowExitConfirm(false);void exitAttempt()}}>Exit test</button></div></div></div>}
  {confirm&&<div className="ps2-overlay"><div className="ps2-dialog ps2-finish-dialog" role="dialog" aria-modal="true" aria-labelledby="ps2-submit-title" aria-describedby="ps2-submit-note">
   <div className="ps2-finish-header">
    <div className="ps2-finish-headline"><div><small>{sectional?"CURRENT SECTION SUMMARY":"ATTEMPT SUMMARY"}</small><h2 id="ps2-submit-title">Ready to submit?</h2><p>{answered} of {questions.length} questions answered</p></div>
     <svg className="ps2-finish-ring" viewBox="0 0 80 80" role="img" aria-label={Math.round(100*answered/Math.max(1,questions.length))+" percent answered"}><circle cx="40" cy="40" r="33" fill="none" stroke="#ffffff25" strokeWidth="5"/><circle cx="40" cy="40" r="33" fill="none" stroke="#b2a4ff" strokeWidth="5" strokeLinecap="round" pathLength="100" strokeDasharray={(100*answered/Math.max(1,questions.length))+" 100"} transform="rotate(-90 40 40)"/><text x="40" y="40" dy=".35em" textAnchor="middle" fill="white" fontSize="20" fontWeight="700">{Math.round(100*answered/Math.max(1,questions.length))}%</text></svg>
    </div>
    <div className="ps2-finish-clock" data-tone={untimed?"normal":seconds<=60?"danger":seconds<=300?"warn":"normal"}>
     <span className="ps2-finish-clock-icon"><Clock size={22} aria-hidden="true"/></span>
     <div className="ps2-finish-clock-main"><small>{untimed?"Practice mode":sectional?"Section time remaining":"Remaining Time"}</small><strong>{untimed?"Untimed":fmt(Math.max(0,Math.floor(seconds)))}</strong></div>
     {!untimed&&<div className="ps2-finish-clock-meta"><small>Hours : Min : Sec</small><span><i aria-hidden="true"/>{seconds<=0?"Time ended":"Timer running"}</span></div>}
    </div>
    {sectional&&!untimed&&<div className="ps2-finish-overall"><span>Total test time remaining</span><b>{fmt(Math.max(0,Math.floor(overallSeconds)))}</b></div>}
   </div>
   <div className="ps2-finish-body">
    <div className="ps2-finish-stats">{[{v:answered,t:"Answered",s:"answered"},{v:skippedCount+notVisitedCount,t:"Unanswered",s:"unanswered"},{v:reviewCount,t:"For review",s:"review"}].map(item=><div key={item.t} data-state={item.s}><strong>{item.v}</strong><span>{item.t}</span></div>)}</div>
    <p className="ps2-finish-review">For review may include answered questions.</p>
    <div className="ps2-finish-note" id="ps2-submit-note"><strong>{skippedCount+notVisitedCount>0?(skippedCount+notVisitedCount)+" "+(skippedCount+notVisitedCount===1?"question remains":"questions remain")+" unanswered.":"All displayed questions answered."}</strong><p>{sectional?"Counts shown for this section. Submitting ends the entire test, including unopened sections. ":""}You may submit now or continue your test. Submitted answers cannot be changed.</p></div>
    {saveError&&<p className="ps2-finish-error" role="alert">{saveError} Continue the test to retry saving.</p>}
    <div className="ps2-finish-actions"><button type="button" className="ps2-primary ps2-finish-submit" disabled={locked||!!saveError} onClick={()=>void finish()}>Submit test <ArrowRight size={17} aria-hidden="true"/></button><button type="button" className="ps2-outline ps2-finish-continue" data-continue-test onClick={()=>setConfirm(false)}>Continue test</button></div>
   </div>
  </div></div>}
  {image&&<div className="ps2-overlay"><div className="ps2-image-modal" role="dialog" aria-modal="true" aria-label="Question image viewer"><div className="ps2-dialog-actions"><button className="ps2-outline" type="button" onClick={()=>setZoom(v=>v>=300?100:v+50)}>Zoom {zoom}%</button><button type="button" className="ps2-outline" onClick={()=>setImage(null)}><X size={18}/> Close</button></div><img src={image.src} alt={image.alt} style={{width:zoom+"%"}}/></div></div>}
 </main>;
}
