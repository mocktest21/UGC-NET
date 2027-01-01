"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {usePathname} from "next/navigation";
import {Flame,Star,Trophy,X,ArrowRight} from "lucide-react";
import BrandLogo from "@/components/brand/BrandLogo";
import {useActionToast} from "@/components/ui/ActionToasts";
import "./achievement-celebration.css";

type Milestone={key:string;rank:number;major:boolean;kind:"test"|"questions"|"streak";amount:number;title:string;detail:string};
type Props={scope:string;completed?:number|null;unique?:number|null;streak?:number|null};
const safePaths=new Set(["/dashboard","/practice/result","/analytics"]);
const safeCount=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;
const number=(n:number)=>n.toLocaleString("en-IN");
const allowed=()=>safePaths.has(window.location.pathname.replace(/\/$/,""))&&document.visibilityState==="visible"&&!document.querySelector(".ps2-shell,.ps2-ready");
const clearForAchievement=()=>allowed()&&!document.querySelector("dialog[open],.mb-bookmark-toast,[data-mb-goal-toast]");
const observedKeys=new Set<string>();
export function activeStudyStreak(days:readonly {day:string;questions:number}[],today:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(today)||!Number.isFinite(Date.parse(today+"T00:00:00Z")))return 0;
 const active=new Set(days.filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d.day)&&safeCount(d.questions)&&d.questions>0&&d.day<=today).map(d=>d.day));
 let cursor=new Date(today+"T00:00:00Z"),count=0;
 if(!active.has(today))cursor.setUTCDate(cursor.getUTCDate()-1);
 while(active.has(cursor.toISOString().slice(0,10))){count++;cursor.setUTCDate(cursor.getUTCDate()-1)}
 return count;
}
function milestones({completed,unique,streak}:Props){
 const all:Milestone[]=[];
 if(safeCount(completed)&&completed===1)all.push({key:"first-test",rank:100,major:true,kind:"test",amount:1,title:"First test completed!",detail:"Your preparation journey has begun."});
 if(safeCount(unique))for(const [amount,rank] of [[100,40],[500,50],[1000,300],[5000,400],[10000,500]]){
  if(unique>=amount)all.push({key:"questions-"+amount,rank,major:amount>=1000,kind:"questions",amount,title:"Unique questions practised!",detail:"Small steps. Extraordinary progress."});
 }
 if(safeCount(streak))for(const [amount,rank] of [[3,10],[7,20],[15,30],[30,200]]){
  if(streak>=amount)all.push({key:"streak-"+amount,rank,major:amount===30,kind:"streak",amount,title:amount+"-day study streak!",detail:"One day at a time. One step closer."});
 }
 return all.sort((a,b)=>b.rank-a.rank);
}
function readSeen(scope:string){
 try{const raw=localStorage.getItem(scope),parsed:unknown=raw?JSON.parse(raw):[];
  if(!Array.isArray(parsed)||!parsed.every(x=>typeof x==="string"))return null;
  return new Set<string>(parsed);
 }catch{return null}
}
function alreadySeen(scope:string,m:Milestone,seen:Set<string>){return seen.has(m.key)||observedKeys.has(scope+":"+m.key)}
function markSeen(scope:string,eligible:Milestone[],seen:Set<string>){
 try{for(const m of eligible)seen.add(m.key);
  localStorage.setItem(scope,JSON.stringify([...seen]));
  for(const m of eligible)observedKeys.add(scope+":"+m.key);
  return true;
 }catch{return false}
}
export default function AchievementCelebration({scope,completed,unique,streak}:Props){
 const pathname=usePathname(),toast=useActionToast();
 const storageKey="mb-achievement-v1:"+scope;
 const eligible=useMemo(()=>milestones({scope,completed,unique,streak}),[scope,completed,unique,streak]);
 const signature=eligible.map(m=>m.key).join("|");
 const [selected,setSelected]=useState<Milestone|null>(null),[compact,setCompact]=useState<Milestone|null>(null);
 const dialog=useRef<HTMLDialogElement>(null),previousFocus=useRef<HTMLElement|null>(null),handled=useRef("");
 // Only these three non-exam pages may claim achievements; no exam route mounts this controller.
 useEffect(()=>{
  if(!scope||!safePaths.has(pathname)||!signature||selected||handled.current===signature)return;
  let alive=true;
  const choose=()=>{
   if(!alive||!clearForAchievement())return;
   const seen=readSeen(storageKey);
   if(!seen)return; // Fail closed if persistent deduplication is unavailable.
   const pick=eligible.find(m=>!alreadySeen(storageKey,m,seen));
   if(!pick){handled.current=signature;return}
   if(pick.major){setSelected(pick);return}
   if(!markSeen(storageKey,eligible,seen))return;
   handled.current=signature;
   if(pick.kind==="streak"){setCompact(pick);return}
   toast({key:"achievement:"+pick.key,tone:"info",title:number(pick.amount)+" unique questions practised!",detail:"Milestone unlocked. Every attempt counts."});
  };
  const observer=new MutationObserver(choose);
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["open"]});
  document.addEventListener("visibilitychange",choose);window.addEventListener("storage",choose);
  choose();
  return()=>{alive=false;observer.disconnect();document.removeEventListener("visibilitychange",choose);window.removeEventListener("storage",choose)};
 },[scope,pathname,signature,eligible,selected,storageKey,toast]);
 useEffect(()=>{
  if(!selected||!scope||!safePaths.has(pathname))return;
  let alive=true,opened=false;
  const node=dialog.current;
  const open=()=>{
   if(!alive||opened||!node||!clearForAchievement())return;
   const seen=readSeen(storageKey);
   if(!seen||alreadySeen(storageKey,selected,seen)||!eligible.some(m=>m.key===selected.key)){setSelected(null);return}
   previousFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
   try{node.showModal();opened=true;
    if(!markSeen(storageKey,eligible,seen)){node.close();setSelected(null);return}
    handled.current=signature;
    node.querySelector<HTMLButtonElement>("[data-keep-going]")?.focus({preventScroll:true});
   }catch{setSelected(null)}
  };
  const observer=new MutationObserver(open);
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["open"]});
  document.addEventListener("visibilitychange",open);window.addEventListener("storage",open);
  open();
  return()=>{alive=false;observer.disconnect();document.removeEventListener("visibilitychange",open);window.removeEventListener("storage",open);if(node?.open)node.close()};
 },[selected,scope,pathname,storageKey,signature,eligible]);
 const dismiss=()=>{dialog.current?.close();setSelected(null);const focus=previousFocus.current;if(focus?.isConnected&&safePaths.has(window.location.pathname.replace(/\/$/,"")))focus.focus({preventScroll:true})};
 if(!scope||!safePaths.has(pathname))return null;
 return <>
 {compact&&<div className="mb-achievement-streak" role="status"><span><Flame size={23} aria-hidden="true"/></span><div><strong>{compact.title}</strong><small>{compact.detail}</small></div></div>}
 {selected&&<dialog ref={dialog} className="mb-achievement-dialog" aria-labelledby="mb-achievement-title" aria-describedby="mb-achievement-detail" onCancel={e=>{e.preventDefault();dismiss()}} onClose={()=>setSelected(null)}>
  <div className="mb-achievement-overlay">
   <header><BrandLogo tone="white" size="nav"/><button type="button" className="mb-achievement-close" aria-label="Close achievement" onClick={dismiss}><X size={20} aria-hidden="true"/></button></header>
   <div className="mb-achievement-center">
    <div className="mb-achievement-orbit" aria-hidden="true"><div className="mb-achievement-ring"/><div className="mb-achievement-ring mb-achievement-ring-inner"/><div className="mb-achievement-gem">{selected.kind==="streak"?<Flame size={57} fill="#ffd36b" stroke="#fff0bc"/>:selected.kind==="test"?<Trophy size={54} fill="#ffd36b" stroke="#fff0bc"/>:<Star size={59} fill="#ffd36b" stroke="#fff0bc"/>}</div><div className="mb-achievement-spark"><i/></div></div>
    <small className="mb-achievement-kicker">MILESTONE UNLOCKED</small>
    {selected.kind==="questions"&&<strong className="mb-achievement-number">{number(selected.amount)}</strong>}
    <h2 id="mb-achievement-title">{selected.title}</h2>
    <p id="mb-achievement-detail">{selected.detail}</p>
    <small className="mb-achievement-context">Your selected exam · verified progress</small>
    <button type="button" className="mb-achievement-continue" data-keep-going onClick={dismiss}>Keep going <ArrowRight size={17} aria-hidden="true"/></button>
    <small className="mb-achievement-tagline">A Buddy for Every Attempt.</small>
   </div>
  </div>
 </dialog>}
 </>;
}
