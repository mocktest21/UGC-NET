"use client";
import {useEffect,useState} from "react";
import "./signature-loading.css";
type LoadingVariant="workspace"|"builder"|"admin"|"notebook"|"table"|"session";
type Props={variant?:LoadingVariant;message?:string;title?:string};
export default function MockMasterLoading({variant="workspace",message,title="Getting things ready"}:Props){
 const [slow,setSlow]=useState(false);
 useEffect(()=>{const timer=window.setTimeout(()=>setSlow(true),12000);return()=>window.clearTimeout(timer)},[]);
 return <div className={"mb-signature-loader mb-signature-loader-"+variant} role="status" aria-live="polite" aria-busy="true">
  <div className="mb-loader-content">
   <div className="mb-loader-brand"><span aria-hidden="true">M</span><strong>Mock Buddy</strong></div>
   <div className="mb-loader-progress" aria-hidden="true"><span/></div>
   <div className="mb-loader-copy"><strong>{title}</strong><p>{message||"Preparing your workspace…"}</p></div>
   {slow&&<p className="mb-loader-slow">This is taking longer than expected. Check your connection and try again if loading continues.</p>}
  </div>
 </div>;
}
