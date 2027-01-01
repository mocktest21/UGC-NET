"use client";
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {CheckCircle2,AlertCircle,Info,X,WifiOff} from "lucide-react";

type Tone="success"|"warning"|"error"|"info";
type Input={title:string;detail?:string;tone?:Tone;key?:string;targetPath?:string};
type Toast=Input&{id:number;path:string;tone:Tone;duration:number};
type Push=(input:Input)=>void;
const Context=createContext<Push>(()=>{});
export function useActionToast(){return useContext(Context)}
const isExam=(path:string)=>path==="/practice/session"||path.startsWith("/practice/session/");
export default function ActionToastProvider({children}:{children:ReactNode}){
 const path=usePathname(),pathRef=useRef(path),sequence=useRef(0);
 pathRef.current=path;
 const [queue,setQueue]=useState<Toast[]>([]),[mounted,setMounted]=useState(false),[blocked,setBlocked]=useState(false);
 const [paused,setPaused]=useState(false),[closing,setClosing]=useState(false);
 const [hidden,setHidden]=useState(false);
 const push=useCallback<Push>(input=>{
  if(isExam(pathRef.current))return;
  const tone=input.tone||"success",id=++sequence.current;
  const item:Toast={...input,id,path:input.targetPath||pathRef.current,tone,duration:tone==="success"?1500:tone==="info"?3500:0};
  setQueue(old=>{
   if(old.some(x=>x.path===item.path&&((input.key&&x.key===input.key)||(!input.key&&x.title===item.title&&x.detail===item.detail))))return old;
   // Important messages take priority over routine success feedback.
   const important=item.duration===0;
   const list=important?[item,...old]:[...old,item];
   return list.slice(0,5);
  });
 },[]);
 useEffect(()=>{setMounted(true)},[]);
 useEffect(()=>{setQueue(old=>old.filter(t=>t.path===path));setPaused(false);setClosing(false)},[path]);
 useEffect(()=>{
  const visibility=()=>setHidden(document.visibilityState==="hidden");
  const refresh=()=>setBlocked(!!document.querySelector("dialog[open],.mb-bookmark-toast,[data-mb-goal-toast]"));
  const observer=new MutationObserver(refresh);
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["open"]});refresh();visibility();
  document.addEventListener("visibilitychange",visibility);
  return()=>{observer.disconnect();document.removeEventListener("visibilitychange",visibility)};
 },[]);
 useEffect(()=>{
  const offline=()=>{if(!isExam(pathRef.current))push({key:"offline",tone:"warning",title:"Connection lost",detail:"Reconnect before trying again."})};
  const online=()=>setQueue(old=>old.filter(t=>t.key!=="offline"));
  window.addEventListener("offline",offline);window.addEventListener("online",online);
  return()=>{window.removeEventListener("offline",offline);window.removeEventListener("online",online)};
 },[push]);
 const current=queue.find(t=>t.path===path),id=current?.id;
 const dismiss=()=>{if(id!==undefined)setQueue(old=>old.filter(t=>t.id!==id))};
 useEffect(()=>{setClosing(false);setPaused(false)},[id]);
 useEffect(()=>{
  if(!current?.duration||paused||blocked||hidden||isExam(path))return;
  const timer=window.setTimeout(()=>setClosing(true),Math.max(0,current.duration-150));
  const end=window.setTimeout(()=>setQueue(old=>old.filter(t=>t.id!==current.id)),current.duration);
  return()=>{window.clearTimeout(timer);window.clearTimeout(end);setClosing(false)};
 },[id,current?.duration,paused,blocked,hidden,path]);
 const Icon=current?.key==="offline"?WifiOff:current?.tone==="success"?CheckCircle2:current?.tone==="info"?Info:AlertCircle;
 const visible=mounted&&current&&!blocked&&!isExam(path);
 return <Context.Provider value={push}>{children}{visible&&createPortal(
  <div key={current.id} className="mb-action-toast" data-tone={current.tone} data-closing={closing} data-paused={paused||hidden} data-student={!path.startsWith("/admin")&&!["/","/login","/signup","/forgot-password","/reset-password"].includes(path)} onPointerEnter={e=>{if(e.pointerType==="mouse")setPaused(true)}} onPointerLeave={()=>setPaused(false)} onFocusCapture={()=>setPaused(true)} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget))setPaused(false)}}>
   <span className="mb-action-toast-icon"><Icon size={19} aria-hidden="true"/></span>
   <div className="mb-action-toast-copy" role={current.tone==="error"||current.tone==="warning"?"alert":"status"}><strong>{current.title}</strong>{current.detail&&<small>{current.detail}</small>}</div>
   <button type="button" aria-label="Dismiss notification" onClick={dismiss}><X size={16} aria-hidden="true"/></button>
   {current.duration>0&&<span className="mb-action-toast-progress" aria-hidden="true" style={{animationDuration:current.duration+"ms"}}/>}
  </div>,document.body)}</Context.Provider>
}
