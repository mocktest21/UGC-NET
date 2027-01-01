"use client";

import {useEffect} from "react";
import {usePathname} from "next/navigation";

// B2 — one delegated, non-blocking interaction layer. Never intercept actions.
// Native buttons and button-style links are supported, including controls added later.
const selector='button, [role="button"], a[href]';
const actionClass=/(?:^|[\s_-])(?:btn|button|primary|secondary|cta|action|actions|outline)(?:[\s_-]|$)/i;
const optOut='[data-no-ripple], [data-mb-ripple="off"], [inert], [aria-disabled="true"], [aria-busy="true"]';

function findControl(event:Event):HTMLElement|null {
 const origin=event.target;
 if(!(origin instanceof Element))return null;
 const control=origin.closest<HTMLElement>(selector);
 if(!control||control.matches(":disabled")||control.closest(optOut))return null;
 if(control instanceof HTMLAnchorElement&&control.getAttribute("role")!=="button"&&control.dataset.mbRipple!=="on"){
  const classes=control.getAttribute("class")||"";
  if(!actionClass.test(classes))return null;
  // Navigation feedback is a separate interaction; plain links stay untouched.
  if(control.closest("nav")||control.hasAttribute("download"))return null;
 }
 if(control.matches("button[type=reset]")&&control.closest("[data-no-ripple]"))return null;
 return control;
}

function ink(style:CSSStyleDeclaration){
 const rgb=style.color.match(/[\d.]+/g)?.slice(0,3).map(Number);
 return rgb&&rgb.length===3&&rgb.every(n=>n>=190)?"#ffffff":"#4f46e5";
}

export default function ButtonRipple(){
 const path=usePathname();
 useEffect(()=>{
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
  const effects=new Map<HTMLElement,{dispose:()=>void;pointer:number|null}>();
  const clear=()=>{for(const item of [...effects.values()])item.dispose()};
  const show=(control:HTMLElement,event:MouseEvent,pointer:number|null)=>{
   if(reduced.matches||document.visibilityState!=="visible"||typeof control.animate!=="function")return;
   const rect=control.getBoundingClientRect();
   if(rect.width<=0||rect.height<=0)return;
   const style=getComputedStyle(control);
   if(style.visibility!=="visible"||style.display==="contents")return;
   // Read the pre-press rectangle and use a separate clipped, non-interactive layer.
   // No children, positioning, overflow or transitions of the actual button are changed.
   effects.get(control)?.dispose();
   const exam=!!control.closest(".ps2-shell, .ps2-ready, [data-exam-window]");
   const duration=exam?240:450;
   const card=control.hasAttribute("data-mb-card");
   const keyboard=event.type==="click"&&event.detail===0;
   const x=keyboard?rect.width/2:Math.max(0,Math.min(rect.width,event.clientX-rect.left));
   const y=keyboard?rect.height/2:Math.max(0,Math.min(rect.height,event.clientY-rect.top));
   const diameter=2*Math.hypot(Math.max(x,rect.width-x),Math.max(y,rect.height-y));
   const layer=document.createElement("span"),wave=document.createElement("span");
   layer.setAttribute("aria-hidden","true");
   layer.style.cssText="position:fixed;display:block;pointer-events:none;overflow:hidden;z-index:2147483646;margin:0;padding:0;border:0;box-sizing:border-box;";
   Object.assign(layer.style,{left:rect.left+"px",top:rect.top+"px",width:rect.width+"px",height:rect.height+"px",borderRadius:style.borderRadius});
   wave.style.cssText="position:absolute;display:block;pointer-events:none;border-radius:50%;margin:0;padding:0;border:0;";
   Object.assign(wave.style,{left:x+"px",top:y+"px",width:diameter+"px",height:diameter+"px",background:ink(style)});
   layer.appendChild(wave);
   // Top-layer dialogs need their ripple inside the dialog rather than behind it.
   const host=control.closest("dialog[open]")||document.body;
   host.appendChild(layer);
   let ripple:Animation|undefined,press:Animation|undefined,layerPress:Animation|undefined;
   let timer=0;
   const dispose=()=>{
    window.clearTimeout(timer);
    ripple?.cancel();press?.cancel();layerPress?.cancel();layer.remove();
    if(effects.get(control)?.dispose===dispose)effects.delete(control);
   };
   effects.set(control,{dispose,pointer});
   try{
    ripple=wave.animate([
     {transform:"translate(-50%,-50%) scale(0)",opacity:exam ? .12 : card ? .15 : .2},
     {transform:"translate(-50%,-50%) scale(1)",opacity:0}
    ],{duration,easing:"cubic-bezier(.15,.55,.3,1)",fill:"both"});
    // Avoid overriding transforms already used by other widgets or exam controls.
    if(!exam&&!card&&control.tagName==="BUTTON"&&style.transform==="none"&&(!style.scale||style.scale==="none")){
     const frames=[{scale:"1"},{scale:".98",offset:.3},{scale:"1"}];
     const options={duration:180,easing:"ease-out"};
     press=control.animate(frames,options);
     layerPress=layer.animate(frames,options);
    }
    timer=window.setTimeout(dispose,duration+60);
   }catch{dispose()}
  };
  const down=(event:PointerEvent)=>{
   if(!event.isTrusted||!event.isPrimary||event.button!==0)return;
   const control=findControl(event);
   if(control)show(control,event,event.pointerId);
  };
  const click=(event:MouseEvent)=>{
   // Pointer gestures already started on press. Keyboard activation gets a centred wave.
   if(!event.isTrusted||event.detail!==0)return;
   const control=findControl(event);
   if(control)show(control,event,null);
  };
  const cancel=(event:PointerEvent)=>{
   for(const item of [...effects.values()])if(item.pointer===event.pointerId)item.dispose();
  };
  const visibility=()=>{if(document.visibilityState!=="visible")clear()};
  document.addEventListener("pointerdown",down,{capture:true,passive:true});
  document.addEventListener("click",click,{capture:true,passive:true});
  document.addEventListener("pointercancel",cancel,{capture:true,passive:true});
  document.addEventListener("scroll",clear,{capture:true,passive:true});
  document.addEventListener("visibilitychange",visibility);
  window.addEventListener("resize",clear,{passive:true});
  reduced.addEventListener?.("change",clear);
  return()=>{
   clear();
   document.removeEventListener("pointerdown",down,true);
   document.removeEventListener("click",click,true);
   document.removeEventListener("pointercancel",cancel,true);
   document.removeEventListener("scroll",clear,true);
   document.removeEventListener("visibilitychange",visibility);
   window.removeEventListener("resize",clear);
   reduced.removeEventListener?.("change",clear);
  };
 },[path]);
 return null;
}
