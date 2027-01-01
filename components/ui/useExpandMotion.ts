"use client";
import {useEffect,useLayoutEffect,useRef} from "react";

// Measure only the existing disclosure shells on user interaction. React changes
// the real open state immediately (including keyboard access); motion is visual only.
export function useExpandMotion(selector:string,changeKey:string|boolean|null,maxWidth?:number){
 const before=useRef(new Map<HTMLElement,number>());
 const playing=useRef(new Map<HTMLElement,Animation>());
 const capture=()=>{
  before.current.clear();
  if(window.matchMedia("(prefers-reduced-motion: reduce)").matches||(maxWidth!==undefined&&!window.matchMedia("(max-width:"+maxWidth+"px)").matches))return;
  document.querySelectorAll<HTMLElement>(selector).forEach(el=>{
   if(!el.getClientRects().length||typeof el.animate!=="function")return;
   const height=el.getBoundingClientRect().height;
   playing.current.get(el)?.cancel();playing.current.delete(el);
   before.current.set(el,height);
  });
 };
 useLayoutEffect(()=>{
  const snapshots=before.current;before.current=new Map();
  if(window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  for(const [el,from] of snapshots){
   if(!el.isConnected||!el.getClientRects().length)continue;
   const to=el.getBoundingClientRect().height;if(Math.abs(to-from)<2)continue;
   // Border-box measurements avoid padding/border offsets. No fill forwards,
   // so dynamic content and responsive sizing immediately regain normal layout.
   const animation=el.animate([
    {height:from+"px",boxSizing:"border-box",overflow:"clip"},
    {height:to+"px",boxSizing:"border-box",overflow:"clip"}
   ],{duration:to>from?280:220,easing:"cubic-bezier(.2,.7,.3,1)"});
   playing.current.set(el,animation);
   const done=()=>{if(playing.current.get(el)===animation)playing.current.delete(el)};
   animation.onfinish=done;animation.oncancel=done;
  }
 },[changeKey]);
 useEffect(()=>{
  const media=window.matchMedia("(prefers-reduced-motion: reduce)");
  const clear=()=>{before.current.clear();for(const a of playing.current.values())a.cancel();playing.current.clear()};
  media.addEventListener?.("change",clear);window.addEventListener("resize",clear);
  return()=>{clear();media.removeEventListener?.("change",clear);window.removeEventListener("resize",clear)};
 },[]);
 return capture;
}
