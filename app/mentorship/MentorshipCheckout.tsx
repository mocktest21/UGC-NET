"use client";

import Link from "next/link";
import {useState} from "react";
import {ArrowLeft,ArrowRight,CalendarDays,CheckCircle2,ChevronDown,Clock3,LockKeyhole,PlusCircle,UserRound,Video} from "lucide-react";
import type {Mentor,MentorSession} from "./mentor-catalog";

// Illustrative availability only. No server slot reservation, payment, or data sharing.
const previewDays=[
 {date:"2026-12-29",slots:["10:00 AM","11:30 AM","02:00 PM","04:00 PM"]},
 {date:"2026-12-30",slots:["09:00 AM","12:00 PM","03:00 PM"]},
 {date:"2026-12-31",slots:["10:00 AM","04:00 PM"]},
 {date:"2027-01-01",slots:[]},
 {date:"2027-01-02",slots:["11:00 AM","03:00 PM"]},
];
const dateFormat=(iso:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat("en-IN",{...options,timeZone:"UTC"}).format(new Date(iso+"T12:00:00Z"));
const fee=(paise:number)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(paise/100);

export default function MentorshipCheckout({mentor,session,preview,backHref}:{mentor:Mentor;session:MentorSession;preview:boolean;backHref:string}){
 const days=preview?previewDays:[];
 const [date,setDate]=useState(days[0]?.date||""),[time,setTime]=useState(""),[preferences,setPreferences]=useState(false),[notes,setNotes]=useState(""),[consent,setConsent]=useState(false),[confirmation,setConfirmation]=useState(false);
 const slots=days.find(d=>d.date===date)?.slots||[];
 const valid=preview&&!!date&&slots.includes(time);
 const price=fee(session.pricePaise);
 const dateLabel=date?dateFormat(date,{weekday:"short",day:"numeric",month:"short",year:"numeric"}):"Select a date";
 const pay=()=>{if(valid)setConfirmation(true)};
 const avatar=<div className="mb-mentor-avatar">{mentor.photoUrl?<img src={mentor.photoUrl} alt={mentor.name}/>:<UserRound aria-hidden="true" strokeWidth={1.6}/>}</div>;
 const mentorSummary=<div className="mb-checkout-mentor">{avatar}<div><h2>{mentor.name}</h2><p className="mb-mentor-subject">{session.title}</p><small>{session.durationMinutes} min · 1-to-1 online session</small></div></div>;
 if(confirmation&&valid)return <section className="mb-mentor-card mb-checkout-confirmation">
  <span className="mb-checkout-confirm-icon"><CheckCircle2 size={36}/></span>
  <h1>Booking confirmation preview</h1><p>This is an illustration of the success screen. No payment was taken and no appointment was booked.</p>
  <div className="mb-checkout-confirm-details">{mentorSummary}<div><small>Date</small><strong>{dateLabel}</strong></div><div><small>Time</small><strong>{time} IST</strong></div><div><small>Session duration</small><strong>{session.durationMinutes} minutes</strong></div><div><small>Illustrative fee</small><strong>{price}</strong></div></div>
  <Link className="mb-mentor-primary" href="/mentorship?preview=1&tab=sessions">View My Sessions <ArrowRight size={15}/></Link>
  <button className="mb-mentor-text-button" type="button" onClick={()=>setConfirmation(false)}>Back to checkout preview</button>
 </section>;
 return <>
 <Link className="mb-mentor-back" href={backHref}><ArrowLeft size={16}/>Back to Mentor Profile</Link>
 <h1>Book Your Session</h1>
 <div className="mb-checkout-grid">
  <section className="mb-mentor-card mb-checkout-mobile-mentor">{mentorSummary}</section>
  <div className="mb-checkout-main">
   <section className="mb-mentor-card mb-checkout-slots">
    <h2><CalendarDays size={18}/>Select Date</h2>
    {days.length?<div className="mb-checkout-dates" role="group" aria-label="Select date">{days.map(d=><button key={d.date} type="button" aria-pressed={d.date===date} onClick={()=>{setDate(d.date);setTime("")}}><small>{dateFormat(d.date,{weekday:"short"})}</small><strong>{dateFormat(d.date,{day:"numeric"})}</strong><small>{dateFormat(d.date,{month:"short"})}</small></button>)}</div>:<p className="mb-mentor-muted">Session availability has not been configured yet.</p>}
    <div className="mb-checkout-divider"/>
    <div className="mb-checkout-section-head"><h2><Clock3 size={18}/>Select Time</h2><small>IST</small></div>
    {slots.length?<div className="mb-checkout-times" role="group" aria-label="Select time">{slots.map(t=><button key={t} type="button" aria-pressed={t===time} onClick={()=>setTime(t)}>{t}</button>)}</div>:<p className="mb-mentor-muted">{days.length?"No slots available. Select another date.":"Booking will open when availability is published."}</p>}
   </section>
   <section className="mb-mentor-card mb-checkout-preferences">
    <button type="button" aria-expanded={preferences} aria-controls="mb-checkout-optional" onClick={()=>setPreferences(v=>!v)}><PlusCircle size={17}/><span>Add session preferences (optional)</span><ChevronDown size={16} className={preferences?"mb-checkout-rotated":""}/></button>
    {preferences&&<div id="mb-checkout-optional" className="mb-checkout-optional">
     <label htmlFor="mb-session-notes">Discussion notes (optional)</label><textarea id="mb-session-notes" maxLength={1000} rows={3} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Anything you want your mentor to know?"/>
     <label className="mb-checkout-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>Share my preparation analytics with this mentor<small>Optional. No analytics are shared in this preview.</small></span></label>
    </div>}
   </section>
  </div>
  <aside className="mb-mentor-card mb-checkout-summary">
   <div className="mb-checkout-desktop-mentor">{mentorSummary}</div>
   <div className="mb-checkout-selected"><span><CalendarDays size={16}/>{dateLabel}</span><span><Clock3 size={16}/>{time?time+" IST":"Select a time"}</span><span><Video size={16}/>{session.durationMinutes} min · online</span></div>
   <div className="mb-checkout-divider"/>
   <div className="mb-checkout-price-row"><small>Session fee</small><strong>{price}</strong></div>
   <div className="mb-checkout-price-row mb-checkout-total"><strong>Total payable</strong><b>{price}</b></div>
   <small className="mb-checkout-terms">Cancellation, refund and booking terms will be available before live payments are enabled.</small>
   <div className="mb-checkout-desktop-pay"><button className="mb-mentor-primary" disabled={!valid} type="button" onClick={pay}><LockKeyhole size={15}/>Pay {price}<ArrowRight size={15}/></button><small>{preview?(valid?"Demo checkout · no payment collected":"Select a time slot to continue"):"Payment not yet enabled"}</small></div>
  </aside>
 </div>
 <div className="mb-checkout-mobile-pay"><button className="mb-mentor-primary" disabled={!valid} type="button" onClick={pay}><LockKeyhole size={15}/>Pay {price}<ArrowRight size={15}/></button><small>{preview?(valid?"Demo checkout · no payment collected":"Select a time slot to continue"):"Payment not yet enabled"}</small></div>
 </>;
}
