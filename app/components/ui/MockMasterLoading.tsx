"use client";
import "./signature-loading.css";
type LoadingVariant="workspace"|"builder"|"admin"|"notebook"|"table"|"session";
type Props={variant?:LoadingVariant;message?:string;title?:string;mascot?:string};
export default function MockMasterLoading({variant="workspace",title="Loading your Mock Buddy page…",message}:Props){
 const label=title||message||"Loading your Mock Buddy page…";
 return <div className={"mb-signature-loader mb-signature-loader-"+variant} role="status" aria-live="polite" aria-busy="true">
  <div className="mb-loader-content">
   <img className="mb-loader-mascot" src="/brand/loaders/signature-buddy.svg" width={320} height={254} alt="" />
   <p className="mb-loader-label">{label}</p>
  </div>
 </div>;
}
