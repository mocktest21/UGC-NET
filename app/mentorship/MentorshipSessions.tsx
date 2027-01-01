"use client";

import Link from "next/link";
import LiveMentorshipSessions from "./LiveMentorshipSessions";
import {useState} from "react";
import {ArrowLeft,ArrowRight,CalendarDays,CalendarPlus,Clock3,Download,UserRound,Video} from "lucide-react";

type Status="Upcoming"|"Completed"|"Cancelled";
export type StudentMentorshipBooking={
 id:string; mentorId:string; mentorName:string; mentorPhoto?:string; sessionId:string;
 title:string; date:string; time:string; durationMinutes:number; paidPaise:number;
 status:Status; paymentStatus:string; refundStatus?:string;
};
const statuses:Status[]=["Upcoming","Completed","Cancelled"];
// These fixtures are reachable only in explicitly labelled design preview.
const sampleBookings:StudentMentorshipBooking[]=[
 {id:"MB-DEMO-001",mentorId:"sample-commerce",mentorName:"Sample Mentor A",sessionId:"planning",title:"Personalised Study Planning",date:"2026-12-30",time:"11:30 AM",durationMinutes:30,paidPaise:39900,status:"Upcoming",paymentStatus:"Sample paid"},
 {id:"MB-DEMO-002",mentorId:"sample-paper1",mentorName:"Sample Mentor B",sessionId:"review",title:"Performance Review",date:"2027-01-02",time:"03:00 PM",durationMinutes:30,paidPaise:29900,status:"Upcoming",paymentStatus:"Sample paid"},
 {id:"MB-DEMO-003",mentorId:"sample-commerce",mentorName:"Sample Mentor A",sessionId:"strategy",title:"Exam Strategy & Guidance",date:"2026-12-24",time:"10:00 AM",durationMinutes:20,paidPaise:29900,status:"Completed",paymentStatus:"Sample paid"},
 {id:"MB-DEMO-004",mentorId:"sample-management",mentorName:"Sample Mentor C",sessionId:"career",title:"Academic & Career Guidance",date:"2026-12-22",time:"04:00 PM",durationMinutes:45,paidPaise:49900,status:"Cancelled",paymentStatus:"Sample paid",refundStatus:"Sample refund pending"},
];
const publishedBookings:StudentMentorshipBooking[]=[]; // Future: authenticated student's bookings, never a shared catalog.
const fmtDate=(date:string)=>new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(date+"T12:00:00Z"));
const fee=(paise:number)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(paise/100);
function Avatar({booking:b}:{booking:StudentMentorshipBooking}){return <div className="mb-mentor-avatar">{b.mentorPhoto?<img src={b.mentorPhoto} alt={b.mentorName}/>:<UserRound aria-hidden="true" strokeWidth={1.6}/>}</div>}
function BookingIdentity({booking:b}:{booking:StudentMentorshipBooking}){return <div className="mb-session-identity"><Avatar booking={b}/><div><h2>{b.title}</h2><p className="mb-mentor-subject">{b.mentorName}</p><small>{b.durationMinutes} min · Online session</small></div></div>}
function Details({booking:b,onBack}:{booking:StudentMentorshipBooking;onBack:()=>void}){
 const [notice,setNotice]=useState("");
 const unavailable=(action:string)=>setNotice(action+" is not available in this design preview. No real booking or payment exists.");
 return <section className="mb-session-detail-wrap">
 <button className="mb-mentor-back mb-session-back" type="button" onClick={onBack}><ArrowLeft size={16}/>Back to My Sessions</button>
 <article className="mb-mentor-card mb-session-detail-card">
 <div className="mb-session-detail-head"><h2>Session Details</h2><span className="mb-session-status" data-status={b.status}>{b.status==="Upcoming"?"Confirmed · Sample":b.status}</span></div>
 <BookingIdentity booking={b}/>
 <dl className="mb-session-facts">
 <div><dt>Booking ID</dt><dd>{b.id}</dd></div>
 <div><dt>Date</dt><dd>{fmtDate(b.date)}</dd></div>
 <div><dt>Time</dt><dd>{b.time} IST</dd></div>
 <div><dt>Duration</dt><dd>{b.durationMinutes} minutes</dd></div>
 <div><dt>Amount paid</dt><dd>{fee(b.paidPaise)} · Sample</dd></div>
 <div><dt>Payment status</dt><dd>{b.paymentStatus}</dd></div>
 {b.refundStatus&&<div><dt>Refund status</dt><dd>{b.refundStatus}</dd></div>}
 </dl>
 <div className="mb-session-detail-actions">
 {b.status==="Upcoming"&&<button type="button" className="mb-session-outline" onClick={()=>unavailable("Add to Calendar")}><CalendarPlus size={16}/>Add to Calendar</button>}
 <button type="button" className="mb-session-outline" onClick={()=>unavailable("Receipt")}><Download size={16}/>Receipt</button>
 </div>
 {b.status==="Upcoming"&&<div className="mb-session-policy-actions"><button type="button" onClick={()=>unavailable("Rescheduling")}>Reschedule</button></div>}
 {b.status==="Upcoming"&&<p className="mb-mentor-muted mb-booking-policy">Self-service cancellation is unavailable. Contact Help &amp; Support for assistance.</p>}{notice&&<p role="status" className="mb-mentor-muted">{notice}</p>}
 </article>
 </section>
}
function PreviewSessions({preview,emptyPreview=false,onExplore,checkoutHref}:{preview:boolean;emptyPreview?:boolean;onExplore:()=>void;checkoutHref:(mentor:string,session:string)=>string}){
 const bookings=preview&&!emptyPreview?sampleBookings:publishedBookings;
 const [status,setStatus]=useState<Status>("Upcoming"),[selected,setSelected]=useState<string|null>(null);
 const booking=bookings.find(b=>b.id===selected);
 if(booking)return <Details key={booking.id} booking={booking} onBack={()=>setSelected(null)}/>;
 if(!bookings.length)return <div className="mb-mentor-card mb-mentor-empty"><CalendarDays size={32} aria-hidden="true"/><h2>No sessions booked yet</h2><p>Find the right mentor and book your first 1-to-1 session.</p><button type="button" className="mb-mentor-primary" onClick={onExplore}>Explore Mentors <ArrowRight size={15}/></button></div>;
 const visible=bookings.filter(b=>b.status===status).sort((a,b)=>status==="Upcoming"?a.date.localeCompare(b.date):b.date.localeCompare(a.date));
 return <section className="mb-session-list">
 <div className="mb-session-filters" role="group" aria-label="Session status">{statuses.map(s=><button key={s} type="button" aria-pressed={status===s} onClick={()=>setStatus(s)}>{s} ({bookings.filter(b=>b.status===s).length})</button>)}</div>
 {!visible.length?<div className="mb-mentor-card mb-mentor-empty"><CalendarDays size={30}/><h2>No {status.toLowerCase()} sessions</h2><button className="mb-mentor-primary" type="button" onClick={onExplore}>Explore Mentors <ArrowRight size={15}/></button></div>:visible.map(b=><article className="mb-mentor-card mb-session-row" key={b.id} data-status={b.status}>
 <BookingIdentity booking={b}/>
 <div className="mb-session-timing"><span><CalendarDays size={15}/>{fmtDate(b.date)}</span><span><Clock3 size={15}/>{b.time} IST</span></div>
 <div className="mb-session-row-actions">
 <button type="button" className="mb-session-outline" onClick={()=>setSelected(b.id)}>View Session</button>
 {b.status==="Upcoming"&&<button type="button" className="mb-mentor-primary" disabled aria-describedby={"join-"+b.id}><Video size={15}/>Join Session</button>}
 {b.status==="Completed"&&<Link className="mb-mentor-primary" href={checkoutHref(b.mentorId,b.sessionId)}>Book Again</Link>}
 {b.status==="Upcoming"&&<small id={"join-"+b.id}>Joining opens at the scheduled time · Preview</small>}
 </div>
 </article>)}
 </section>
}

export default function MentorshipSessions(props:{preview:boolean;emptyPreview?:boolean;onExplore:()=>void;checkoutHref:(mentor:string,session:string)=>string}){return props.preview?<PreviewSessions {...props}/>:<LiveMentorshipSessions onExplore={props.onExplore} checkoutHref={props.checkoutHref}/>;}
