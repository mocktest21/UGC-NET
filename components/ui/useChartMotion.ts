"use client";
import {useEffect,useRef} from "react";

// Animate a chart only at its first visible appearance in this route visit.
// Data dimensions are never changed; the transform is purely visual.
export function useChartMotion(rootSelector:string,scope:string,ready:boolean){
 const seen=useRef(new Set<string>()),lastScope=useRef(scope);
 useEffect(()=>{
  if(lastScope.current!==scope){lastScope.current=scope;seen.current.clear()}
  if(!ready)return;
  const root=document.querySelector(rootSelector);
  if(!root||typeof IntersectionObserver==="undefined")return;
  const media=window.matchMedia("(prefers-reduced-motion: reduce)");
  const running=new Set<Animation>();
  const observer=new IntersectionObserver(entries=>{
   for(const entry of entries){
    if(!entry.isIntersecting||!entry.target.getClientRects().length)continue;
    const group=entry.target as HTMLElement,key=group.dataset.m8Group;
    if(!key)continue;
    const fills=Array.from(group.querySelectorAll<HTMLElement>(".mban-bar>span,.rs3-bar>span,.mban-stack>span,.rs3-history-track>i,.rs3-timing-fill,.mban-metric-track>i")).filter(el=>el.closest("[data-m8-group]")===group&&el.getClientRects().length>0);
    const arcs=Array.from(group.querySelectorAll<SVGCircleElement>("[data-m8-arc]")).filter(el=>el.closest("[data-m8-group]")===group&&el.getClientRects().length>0);
    if(!fills.length&&!arcs.length)continue;
    observer.unobserve(group);
    if(seen.current.has(key))continue;
    seen.current.add(key);
    if(media.matches)continue;
    for(const fill of fills){
     if(!fill.getClientRects().length||typeof fill.animate!=="function")continue;
     const vertical=!!fill.closest(".mban-stack,.rs3-history-track,.rs3-timing-slot");
     // The whole stack is animated separately in CSS-free WAAPI below; individual
     // paper segments are not scaled independently to avoid misleading positions.
     if(fill.closest(".mban-stack"))continue;
     const origin=vertical?"center bottom":"left center";
     const animation=fill.animate([{transform:vertical?"scaleY(0)":"scaleX(0)",transformOrigin:origin},{transform:vertical?"scaleY(1)":"scaleX(1)",transformOrigin:origin}],{duration:550,easing:"cubic-bezier(.2,.7,.3,1)"});
     running.add(animation);animation.onfinish=animation.oncancel=()=>{running.delete(animation)};
    }
    for(const arc of arcs){
     const dash=arc.getAttribute("stroke-dasharray");if(!dash||typeof arc.animate!=="function")continue;
     const animation=arc.animate([{strokeDasharray:"0 100"},{strokeDasharray:dash}],{duration:550,easing:"cubic-bezier(.2,.7,.3,1)"});
     running.add(animation);animation.onfinish=animation.oncancel=()=>{running.delete(animation)};
    }
    group.querySelectorAll<HTMLElement>(".mban-stack").forEach(stack=>{
     if(!stack.getClientRects().length||typeof stack.animate!=="function")return;
     const animation=stack.animate([{transform:"scaleY(0)",transformOrigin:"center bottom"},{transform:"scaleY(1)",transformOrigin:"center bottom"}],{duration:550,easing:"cubic-bezier(.2,.7,.3,1)"});
     running.add(animation);animation.onfinish=animation.oncancel=()=>{running.delete(animation)};
    });
   }
  },{threshold:0.01});
  const observed=new WeakSet<Element>();
  const scan=()=>root.querySelectorAll<HTMLElement>("[data-m8-group]").forEach(group=>{
   if(!observed.has(group)&&!seen.current.has(group.dataset.m8Group||"")){observed.add(group);observer.observe(group)}
  });
  const changes=new MutationObserver(scan);changes.observe(root,{childList:true,subtree:true});
  const stop=()=>{if(media.matches)for(const animation of running)animation.cancel()};
  media.addEventListener?.("change",stop);scan();
  return()=>{changes.disconnect();observer.disconnect();media.removeEventListener?.("change",stop);for(const animation of running)animation.cancel()};
 },[rootSelector,scope,ready]);
}
