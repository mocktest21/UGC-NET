"use client";
import {useEffect,useId,useRef,type ReactNode} from "react";
import {Search,X,SlidersHorizontal} from "lucide-react";

export function SearchField({value,onChange,label,placeholder,className="",disabled=false}:{value:string;onChange:(v:string)=>void;label:string;placeholder?:string;className?:string;disabled?:boolean}){
 const ref=useRef<HTMLInputElement>(null);
 return <div className={className+" mb-filter-search"}><Search size={17} aria-hidden="true"/><input ref={ref} type="search" aria-label={label} value={value} placeholder={placeholder} disabled={disabled} onChange={e=>onChange(e.target.value)}/>{value&&<button type="button" disabled={disabled} aria-label={"Clear "+label.toLowerCase()} onClick={()=>{onChange("");ref.current?.focus()}}><X size={16} aria-hidden="true"/></button>}</div>;
}
export function MatchText({text,query}:{text:string;query:string}){
 const term=query.trim();if(!term)return <>{text}</>;
 // Match only literal text, not regular expressions or injected HTML.
 const lower=text.toLowerCase(),needle=term.toLowerCase(),parts:ReactNode[]=[];
 let start=0,index=lower.indexOf(needle),count=0;
 while(index>=0&&count<30){parts.push(text.slice(start,index),<mark className="mb-filter-match" key={index}>{text.slice(index,index+term.length)}</mark>);start=index+term.length;count++;index=lower.indexOf(needle,start)}
 parts.push(text.slice(start));return <>{parts}</>;
}
export function useFilterMotion(selector:string,signature:string,ready=true){
 const previous=useRef<string|null>(null);
 useEffect(()=>{
  if(!ready)return;
  if(previous.current===null){previous.current=signature;return}
  if(previous.current===signature)return;
  previous.current=signature;
  if(window.matchMedia("(prefers-reduced-motion: reduce)").matches||document.querySelector(".ps2-shell,.ps2-ready"))return;
  const element=document.querySelector<HTMLElement>(selector);
  if(!element||!element.getClientRects().length||typeof element.animate!=="function")return;
  const animation=element.animate([{opacity:.65},{opacity:1}],{duration:180,easing:"ease-out"});
  return()=>animation.cancel();
 },[selector,signature,ready]);
}
// The same live filter controls are rendered on desktop and in the mobile dialog.
// Hidden desktop controls remain outside the focus order on mobile; dialog uses native focus management.
export function MobileGlassFilters({children,count=0,summary,onReset,disabled=false}:{children:ReactNode;count?:number;summary?:string;onReset:()=>void;disabled?:boolean}){
 const dialog=useRef<HTMLDialogElement>(null),id=useId();
 useEffect(()=>{
  const query=window.matchMedia("(max-width:760px)");
  const resize=()=>{if(!query.matches&&dialog.current?.open)dialog.current.close()};
  query.addEventListener("change",resize);return()=>query.removeEventListener("change",resize);
 },[]);
 return <>
  <button type="button" className="mb-filter-mobile-trigger" aria-haspopup="dialog" aria-controls={id} disabled={disabled} onClick={()=>{if(!dialog.current?.open&&window.matchMedia("(max-width:760px)").matches)dialog.current?.showModal()}}><SlidersHorizontal size={16} aria-hidden="true"/> Filters{count>0&&<span>{count}</span>}</button>
  <dialog id={id} ref={dialog} className="mb-filter-glass-dialog" aria-labelledby={id+"-title"}>
   <header><div><small>REFINE RESULTS</small><h2 id={id+"-title"}>Filters</h2></div><button type="button" className="mb-filter-close" aria-label="Close filters" onClick={()=>dialog.current?.close()}><X size={20} aria-hidden="true"/></button></header>
   <div className="mb-filter-dialog-fields">{children}</div>
   {summary&&<p className="mb-filter-summary" aria-live="polite">{summary}</p>}
   <footer><button type="button" className="mb-filter-reset" disabled={disabled} onClick={onReset}>Reset</button><button type="button" className="mb-filter-done" onClick={()=>dialog.current?.close()}>Done</button></footer>
  </dialog>
 </>;
}
