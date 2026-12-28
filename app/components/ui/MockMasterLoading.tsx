"use client";
import {useEffect,useState} from "react";
import "./signature-loading.css";
type LoadingVariant="workspace"|"builder"|"admin"|"notebook"|"table"|"session";
type Mascot="thinking-buddy"|"test-builder-buddy"|"personal-space-buddy"|"online-mentorship-buddy";
type Props={variant?:LoadingVariant;message?:string;title?:string;mascot?:Mascot};
export default function MockMasterLoading({variant="workspace",message,title="Getting things ready",mascot}:Props){
 const [slow,setSlow]=useState(false);
 const [reduceMotion,setReduceMotion]=useState(true);
 useEffect(()=>{const mq=window.matchMedia("(prefers-reduced-motion: reduce)");const sync=()=>setReduceMotion(mq.matches);sync();mq.addEventListener("change",sync);return()=>mq.removeEventListener("change",sync)},[]);
 const art=mascot||(variant==="builder"||variant==="session"?"test-builder-buddy":undefined);
 const [imageFailed,setImageFailed]=useState(false);
 useEffect(()=>{const timer=window.setTimeout(()=>setSlow(true),12000);return()=>window.clearTimeout(timer)},[]);
 return <div className={"mb-signature-loader mb-signature-loader-"+variant} role="status" aria-live="polite" aria-busy="true">
  <div className="mb-loader-content">
   <div className="mb-loader-brand">{art&&!reduceMotion&&!imageFailed?<img className="mb-loader-mascot" src={"/brand/loaders/"+art+".svg"} width={340} height={250} alt="" onError={()=>setImageFailed(true)}/>:<span aria-hidden="true">M</span>}<strong>Mock Buddy</strong></div>
   <div className="mb-loader-progress" aria-hidden="true"><span/></div>
   <div className="mb-loader-copy"><strong>{title}</strong><p>{message||"Preparing your workspace…"}</p></div>
   {slow&&<p className="mb-loader-slow">This is taking longer than expected. Check your connection and try again if loading continues.</p>}
  </div>
 </div>;
}
