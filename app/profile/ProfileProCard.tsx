"use client";
import {ArrowRight,Crown,Zap,ClipboardList,BarChart3,Target,ShieldCheck,Clock} from "lucide-react";
export type ProfileMembership={status:"unavailable"|"free"}|{status:"active"|"expiring"|"expired";plan:string;validUntil:string;daysRemaining:number};
// Explicit, labelled design fixtures only. Never infer an entitlement from URL parameters.
export function previewMembership(status:"free"|"active"|"expiring"|"expired"):ProfileMembership{
 if(status==="free")return {status};
 const days=status==="active"?184:status==="expiring"?7:0;
 const date=new Date();date.setDate(date.getDate()+(status==="expired"?-1:days));
 return {status,plan:"PRO Membership",validUntil:new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"long",year:"numeric",timeZone:"Asia/Kolkata"}).format(date),daysRemaining:days};
}
export default function ProfileProCard({membership,onAction}:{membership:ProfileMembership;onAction:()=>void}){
 const active=membership.status==="active",expiring=membership.status==="expiring",expired=membership.status==="expired";
 const title=active?"You're a PRO!":expiring?"Keep your momentum.":expired?"Ready for your next step?":"Aim Higher. Prepare Better.";
 const cta=active?"Manage Membership":expiring?"Renew PRO":expired?"Reactivate PRO":"Explore PRO Plans";
 return <section className="mb-profile-pro" aria-label="Mock Buddy PRO membership">
  <div className="mb-profile-pro-head"><strong>Mock Buddy PRO</strong><Crown size={24} aria-hidden="true"/>{active&&<span className="mb-profile-pro-active"><i/>Active</span>}</div>
  <h2>{title}</h2>
  <p>{active?"Keep moving closer to your goal.":expiring?"Your PRO membership is ending soon.":expired?"Your previous membership has ended.":"Your next step towards NET & JRF."}</p>
  {membership.status==="active"?<div className="mb-profile-pro-details"><div className="mb-profile-pro-plan"><span><small>Current plan</small><strong>{membership.plan}</strong></span><ShieldCheck size={23}/></div><div className="mb-profile-pro-dates"><span><small>Valid until</small><strong>{membership.validUntil}</strong></span><span><small>Remaining</small><strong>{membership.daysRemaining} days</strong></span></div></div>:membership.status==="expiring"?<div className="mb-profile-pro-warning"><Clock size={25}/><span><strong>{membership.daysRemaining} days remaining</strong><small>Valid until {membership.validUntil}</small></span></div>:membership.status==="expired"?<div className="mb-profile-pro-warning"><Clock size={25}/><span><strong>Membership expired</strong><small>Ended {membership.validUntil}</small></span></div>:<div className="mb-profile-pro-pillars">{[{Icon:ClipboardList,label:"Practise"},{Icon:BarChart3,label:"Analyse"},{Icon:Target,label:"Improve"}].map(({Icon,label})=><div key={label}><Icon size={20} aria-hidden="true"/><span>{label}</span></div>)}</div>}
  <button type="button" className="mb-profile-pro-cta" onClick={onAction}>{!active&&<Zap size={16}/>}<span>{cta}</span><ArrowRight size={16}/></button>
  {membership.status==="unavailable"&&<small className="mb-profile-pro-note">Plans coming soon</small>}
 </section>;
}
