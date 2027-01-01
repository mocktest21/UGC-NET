"use client";
import {FormSpinner} from "@/components/ui/SmartFormFeedback";

import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import {mentorRpc,istDate,istTime,addDays,type Slot} from "./mentor-api";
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
 const [startDay,setStartDay]=useState(()=>istDate(new Date())),[liveSlots,setLiveSlots]=useState<Slot[]>([]),[loading,setLoading]=useState(!preview),[error,setError]=useState(""),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);const request=useRef<{slot:string;id:string}|null>(null),lock=useRef(false);
 const days=preview?previewDays:Array.from({length:7},(_,i)=>({date:addDays(startDay,i),slots:liveSlots.filter(s=>istDate(s.starts_at)===addDays(startDay,i)&&s.booking_enabled).map(s=>s.starts_at)}));
 const [date,setDate]=useState(days[0]?.date||""),[time,setTime]=useState(""),[preferences,setPreferences]=useState(false),[notes,setNotes]=useState(""),[consent,setConsent]=useState(false),[confirmation,setConfirmation]=useState<{dateLabel:string;timeLabel:string;bookingId?:string}|null>(null);
 const slots=days.find(d=>d.date===date)?.slots||[];
 useEffect(()=>{if(preview)return;let alive=true;setLoading(true);setError("");setLiveSlots([]);setTime("");setDate(startDay);async function load(){try{const rows=await mentorRpc("student_mentor_slots",{p_service_id:session.id,p_start_date:startDay,p_days:7});if(!Array.isArray(rows))throw Error();if(alive)setLiveSlots(rows);}catch{if(alive)setError("Availability could not be loaded. Please retry.");}finally{if(alive)setLoading(false)}}void load();return()=>{alive=false}},[preview,session.id,startDay,reload]);
 const valid=!!date&&slots.includes(time)&&(preview||session.booking_enabled===true&&session.pricePaise===0)&&!loading;
 const timeLabel=preview?time:time?istTime(time):"";
 const price=fee(session.pricePaise);
 const dateLabel=date?dateFormat(date,{weekday:"short",day:"numeric",month:"short",year:"numeric"}):"Select a date";
 async function pay(){if(!valid||lock.current)return;if(preview){setConfirmation({dateLabel,timeLabel});return;}lock.current=true;setBusy(true);setError("");try{if(!request.current||request.current.slot!==time)request.current={slot:time,id:crypto.randomUUID()};const id=await mentorRpc("student_mentor_book",{p_service_id:session.id,p_start:time,p_request_id:request.current.id,p_notes:notes||null,p_consent:consent});if(typeof id!=="string"||!id)throw Error("Booking not confirmed.");setConfirmation({dateLabel,timeLabel,bookingId:id});}catch(e){setError(e instanceof Error?e.message:"Booking failed. Check My Sessions before trying again.");}finally{setBusy(false);lock.current=false}}
 const avatar=<div className="mb-mentor-avatar">{mentor.photoUrl?<img src={mentor.photoUrl} alt={mentor.name}/>:<UserRound aria-hidden="true" strokeWidth={1.6}/>}</div>;
 const mentorSummary=<div className="mb-checkout-mentor">{avatar}<div><h2>{mentor.name}</h2><p className="mb-mentor-subject">{session.title}</p><small>{session.durationMinutes} min · 1-to-1 online session</small></div></div>;
 if(confirmation)return <section className="mb-mentor-card mb-checkout-confirmation mb-booking-pass" aria-labelledby="mb-booking-pass-title">
  <header className="mb-booking-pass-head"><span className="mb-booking-pass-check"><CheckCircle2 size={31} aria-hidden="true"/></span><h1 id="mb-booking-pass-title">{preview?"Booking preview":"You're all set!"}</h1><p role="status">{preview?"Demo only · no appointment booked or payment taken.":"Your mentorship session is confirmed."}</p></header>
  <div className="mb-booking-pass-body">
   <div className="mb-booking-pass-identity">{avatar}<div><h2>{mentor.name}</h2><p>{session.title}</p></div><span className="mb-booking-pass-status">{preview?"Preview":"Confirmed"}</span></div>
   <div className="mb-booking-pass-grid">{[{Icon:CalendarDays,label:"Date",value:confirmation.dateLabel},{Icon:Clock3,label:"Time (IST)",value:confirmation.timeLabel},{Icon:Clock3,label:"Duration",value:session.durationMinutes+" minutes"},{Icon:Video,label:"Session mode",value:"Online"}].map(({Icon,label,value})=><div key={label}><span><Icon size={15} aria-hidden="true"/>{label}</span><strong>{value}</strong></div>)}</div>
   <p className="mb-booking-pass-note">{preview?"Sample details for design preview.":"Meeting details and joining availability appear in My Sessions."}</p>
   <Link className="mb-mentor-primary mb-booking-pass-primary" href={preview?"/mentorship?preview=1&tab=sessions":"/mentorship?tab=sessions"}>View My Sessions <ArrowRight size={15} aria-hidden="true"/></Link>
   <Link className="mb-booking-pass-back" href={preview?"/mentorship?preview=1":"/mentorship"}>Back to mentorship</Link>
   {preview&&<button className="mb-mentor-text-button" type="button" onClick={()=>setConfirmation(null)}>Back to checkout preview</button>}
  </div>
 </section>;
 return <>
 <Link className="mb-mentor-back" href={backHref}><ArrowLeft size={16}/>Back to Mentor Profile</Link>
 <h1>Book Your Session</h1>
 <div className="mb-checkout-grid">
  <section className="mb-mentor-card mb-checkout-mobile-mentor">{mentorSummary}</section>
  <div className="mb-checkout-main">
   <section className="mb-mentor-card mb-checkout-slots">
    <h2><CalendarDays size={18}/>Select Date</h2>{!preview&&<div className="mb-mentor-inline"><button className="mb-mentor-text-button" disabled={busy||startDay<=istDate(new Date())} onClick={()=>setStartDay(v=>addDays(v,-7))}>Previous week</button><button className="mb-mentor-text-button" disabled={busy||startDay>=addDays(istDate(new Date()),84)} onClick={()=>setStartDay(v=>addDays(v,7))}>Next week</button></div>}{error&&<p role="alert">{error} <button className="mb-mentor-text-button" disabled={busy} onClick={()=>setReload(v=>v+1)}>Refresh slots</button></p>}{loading&&<p className="mb-mentor-muted">Loading availability…</p>}{!preview&&session.pricePaise>0&&<p className="mb-mentor-muted">Paid booking is not yet available.</p>}
    {days.length?<div className="mb-checkout-dates" role="group" aria-label="Select date">{days.map(d=><button key={d.date} type="button" disabled={busy||loading} aria-pressed={d.date===date} onClick={()=>{setDate(d.date);setTime("")}}><small>{dateFormat(d.date,{weekday:"short"})}</small><strong>{dateFormat(d.date,{day:"numeric"})}</strong><small>{dateFormat(d.date,{month:"short"})}</small></button>)}</div>:<p className="mb-mentor-muted">Session availability has not been configured yet.</p>}
    <div className="mb-checkout-divider"/>
    <div className="mb-checkout-section-head"><h2><Clock3 size={18}/>Select Time</h2><small>IST</small></div>
    {slots.length?<div className="mb-checkout-times" role="group" aria-label="Select time">{slots.map(t=><button key={t} type="button" disabled={busy} aria-pressed={t===time} onClick={()=>setTime(t)}>{preview?t:istTime(t)}</button>)}</div>:<p className="mb-mentor-muted">{days.length?"No slots available. Select another date.":"Booking will open when availability is published."}</p>}
   </section>
   {!preview&&<section className="mb-mentor-card"><h2>What would you like to discuss?</h2><p className="mb-mentor-muted">Any topic is welcome. You can leave this blank.</p><div className="mb-mentor-tags">{Array.from(new Set([...mentor.expertise,...mentor.sessions.filter(s=>!s.is_general).map(s=>s.title)])).slice(0,8).map(t=><button className="mb-topic-suggestion" disabled={busy} type="button" key={t} onClick={()=>setNotes(v=>v.includes(t)?v:[v,t].filter(Boolean).join("; ").slice(0,1000))}>{t}</button>)}</div><textarea className="mb-discussion-notes" aria-label="Discussion topic (optional)" maxLength={1000} rows={3} value={notes} disabled={busy} onChange={e=>setNotes(e.target.value)} placeholder="Write your own topic or question…"/></section>}
   <section className="mb-mentor-card mb-checkout-preferences">
    <button type="button" aria-expanded={preferences} aria-controls="mb-checkout-optional" onClick={()=>setPreferences(v=>!v)}><PlusCircle size={17}/><span>Add session preferences (optional)</span><ChevronDown size={16} className={preferences?"mb-checkout-rotated":""}/></button>
    {preferences&&<div id="mb-checkout-optional" className="mb-checkout-optional">
     {preview&&<><label htmlFor="mb-session-notes">Discussion notes (optional)</label><textarea id="mb-session-notes" maxLength={1000} rows={3} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Anything you want your mentor to know?"/></>}
     <label className="mb-checkout-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>Share my selected exam’s preparation analytics with this mentor<small>{preview?"Optional. No analytics are shared in this preview.":"Optional. Only the assigned mentor account can access summaries for the exam selected when you book; you can revoke consent."}</small></span></label>
    </div>}
   </section>
  </div>
  <aside className="mb-mentor-card mb-checkout-summary">
   <div className="mb-checkout-desktop-mentor">{mentorSummary}</div>
   <div className="mb-checkout-selected"><span><CalendarDays size={16}/>{dateLabel}</span><span><Clock3 size={16}/>{time?timeLabel+" IST":"Select a time"}</span><span><Video size={16}/>{session.durationMinutes} min · online</span></div>
   <div className="mb-checkout-divider"/>
   <div className="mb-checkout-price-row"><small>Session fee</small><strong>{price}</strong></div>
   <div className="mb-checkout-price-row mb-checkout-total"><strong>Total payable</strong><b>{price}</b></div>
   <small className="mb-checkout-terms mb-booking-policy">Self-service cancellation is not available after booking. To request cancellation, contact <Link href="/profile/support">Help &amp; Support</Link>. Paid bookings remain unavailable until payment and refund terms are published.</small>
   <div className="mb-checkout-desktop-pay"><button className="mb-mentor-primary" disabled={!valid||busy} aria-busy={busy} type="button" onClick={()=>void pay()}>{busy?<FormSpinner/>:<LockKeyhole size={15}/>}{busy?"Booking…":preview?"Pay "+price:session.pricePaise===0?"Confirm free booking":"Payment unavailable"}<ArrowRight size={15}/></button><small>{preview?(valid?"Demo checkout · no payment collected":"Select a time slot to continue"):session.pricePaise===0?"No payment required":"Payment not yet enabled"}</small></div>
  </aside>
 </div>
 <div className="mb-checkout-mobile-pay"><small className="mb-booking-policy-mobile">No self-service cancellation. <Link href="/profile/support">Contact support</Link> for cancellation requests.</small><button className="mb-mentor-primary" disabled={!valid||busy} aria-busy={busy} type="button" onClick={()=>void pay()}>{busy?<FormSpinner/>:<LockKeyhole size={15}/>}{busy?"Booking…":preview?"Pay "+price:session.pricePaise===0?"Confirm free booking":"Payment unavailable"}<ArrowRight size={15}/></button><small>{preview?(valid?"Demo checkout · no payment collected":"Select a time slot to continue"):session.pricePaise===0?"No payment required":"Payment not yet enabled"}</small></div>
 </>;
}
