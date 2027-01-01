"use client";
import {useExpandMotion} from "@/components/ui/useExpandMotion";
import {SearchField,useFilterMotion} from "@/components/ui/FilterInteractions";
import {recordFeature} from "@/lib/student/feature-usage";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {useEffect,useMemo,useState} from "react";
import MentorshipCheckout from "./MentorshipCheckout";
import MentorshipSessions from "./MentorshipSessions";
import {ArrowLeft,ArrowRight,BadgeCheck,BriefcaseBusiness,ChevronDown,GraduationCap,Languages,Search,Star,UserRound,Video} from "lucide-react";
import {previewMentors,type Mentor,type MentorSession} from "./mentor-catalog";
import {mentorRpc,mentorPhoto} from "./mentor-api";
type CatalogRow={id:string;name:string;subjects:string[];headline?:string;bio?:string;qualifications:string[];expertise:string[];languages:string[];education:{title:string;detail?:string}[];experience_years?:number;photo_path:string|null;verified:boolean;rating:number|null;review_count:number;completed_sessions:number;sessions:MentorSession[]};

const fee=(paise:number)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(paise/100);
function Avatar({mentor}:{mentor:Mentor}){return <div className="mb-mentor-avatar">{mentor.photoUrl?<img src={mentor.photoUrl} alt={mentor.name}/>:<UserRound aria-hidden="true" strokeWidth={1.6}/>}</div>}
function route(preview:boolean,mentor?:string,session?:string,checkout=false){const p=new URLSearchParams();if(preview)p.set("preview","1");if(mentor)p.set("mentor",mentor);if(session)p.set("session",session);if(checkout)p.set("checkout","1");return "/mentorship"+(p.size?"?"+p.toString():"")}
function MentorCard({mentor,preview}:{mentor:Mentor;preview:boolean}){
 const starting=mentor.sessions.length?Math.min(...mentor.sessions.map(s=>s.pricePaise)):null;
 return <article className="mb-mentor-card mb-mentor-tile">
 <div className="mb-mentor-tile-head"><Avatar mentor={mentor}/><div><h2>{mentor.name}{mentor.verified&&<BadgeCheck size={16} aria-label="Verified mentor"/>}</h2><p className="mb-mentor-subject">{mentor.subjects.join(" · ")}</p>{mentor.headline&&<p>{mentor.headline}</p>}</div></div>
 {mentor.qualifications?.length?<p className="mb-mentor-muted">{mentor.qualifications.join(" · ")}</p>:null}
 {mentor.expertise.length>0&&<div className="mb-mentor-tags">{mentor.expertise.slice(0,3).map(t=><span key={t}>{t}</span>)}</div>}
 {mentor.rating!=null&&mentor.reviewCount!=null&&mentor.reviewCount>0&&<div className="mb-mentor-rating"><Star size={14}/><strong>{mentor.rating.toFixed(1)}</strong><small>({mentor.reviewCount} reviews)</small></div>}
 <div className="mb-mentor-tile-footer"><div><small>{starting==null?"Sessions":"Starting from"}</small><strong>{starting==null?"Coming soon":fee(starting)}</strong></div><Link className="mb-mentor-primary" href={route(preview,mentor.id)}>View Profile <ArrowRight size={14}/></Link></div>
 </article>
}
function Profile({mentor,preview,initialSession}:{mentor:Mentor;preview:boolean;initialSession?:string|null}){
 const [selected,setSelected]=useState(mentor.sessions.some(s=>s.id===initialSession)?initialSession||"":mentor.sessions.find(s=>s.is_general)?.id||mentor.sessions[0]?.id||""),[more,setMore]=useState(false);
 const captureBio=useExpandMotion(".mb-mentor-bio",more);
 const session=mentor.sessions.find(s=>s.id===selected);
 const select=(s:MentorSession)=>setSelected(s.id);
 return <>
 <Link className="mb-mentor-back" href={route(preview)}><ArrowLeft size={16}/>Back to Mentors</Link>
 <section className="mb-mentor-card mb-mentor-profile-head">
 <Avatar mentor={mentor}/><div className="mb-mentor-identity"><h1>{mentor.name}{mentor.verified&&<BadgeCheck size={22} aria-label="Verified mentor"/>}</h1><p className="mb-mentor-subject">{[mentor.headline,...mentor.subjects].filter(Boolean).join(" · ")}</p>{mentor.qualifications?.length?<p>{mentor.qualifications.join(" · ")}</p>:null}<div className="mb-mentor-meta">{mentor.experienceYears!=null&&<span><BriefcaseBusiness size={15}/>{mentor.experienceYears} years experience</span>}{mentor.languages?.length?<span><Languages size={15}/>{mentor.languages.join(" & ")}</span>:null}</div></div>
 {(mentor.rating!=null&&!!mentor.reviewCount||mentor.completedSessions!=null)&&<div className="mb-mentor-profile-stats">{mentor.rating!=null&&!!mentor.reviewCount&&<><strong><Star size={18}/>{mentor.rating.toFixed(1)}</strong><small>{mentor.reviewCount} reviews</small></>}{mentor.completedSessions!=null&&<small>{mentor.completedSessions} sessions</small>}</div>}
 </section>
 <div className="mb-mentor-profile-grid">
 <div className="mb-mentor-info">
 {mentor.bio&&<section className="mb-mentor-card"><h2>About the Mentor</h2><p id="mb-mentor-bio" className={more?"mb-mentor-bio expanded":"mb-mentor-bio"}>{mentor.bio}</p>{mentor.bio.length>180&&<button className="mb-mentor-text-button" onClick={()=>{captureBio();setMore(v=>!v)}} aria-expanded={more} aria-controls="mb-mentor-bio">{more?"Read less":"Read more"}</button>}</section>}
 {mentor.expertise.length>0&&<section className="mb-mentor-card"><h2>Areas of Expertise</h2><div className="mb-mentor-tags">{mentor.expertise.map(t=><span key={t}>{t}</span>)}</div></section>}
 {mentor.education?.length?<details className="mb-mentor-card mb-mentor-detail" open><summary>Education & Experience <ChevronDown size={16}/></summary><div className="mb-mentor-education">{mentor.education.map((e,i)=><div key={i}><span><GraduationCap size={19}/></span><div><strong>{e.title}</strong>{e.detail&&<small>{e.detail}</small>}</div></div>)}</div></details>:null}
 {mentor.reviews?.length?<details className="mb-mentor-card mb-mentor-detail" open><summary>Student Reviews <ChevronDown size={16}/></summary>{mentor.reviews.map(r=><article key={r.id} className="mb-mentor-review"><span><Star size={14}/>{r.rating.toFixed(1)} / 5</span><p>{r.text}</p>{r.author&&<small>{r.author}</small>}</article>)}</details>:null}
 </div>
 <aside className="mb-mentor-card mb-mentor-book"><h2>Book a Session</h2><p className="mb-mentor-muted mb-mentor-inline"><Video size={16}/>Private 1-to-1 online session</p>{mentor.sessions.some(s=>s.is_general)&&<p className="mb-mentor-muted">Talk about anything you need guidance on. Optional presets are only suggestions.</p>}
 {mentor.sessions.length?<fieldset className="mb-mentor-options"><legend>{mentor.sessions.some(s=>s.is_general)?"General booking · presets optional":"Session options"}</legend>{mentor.sessions.map(s=><label key={s.id} className="mb-mentor-option" data-selected={selected===s.id}><input type="radio" name="mentor-session" value={s.id} checked={selected===s.id} onChange={()=>select(s)}/><span><strong>{s.title}</strong><small>{s.durationMinutes} min</small>{s.is_general?<small>Discuss any topic. No preset required.</small>:s.description&&<small>{s.description}</small>}</span><b>{fee(s.pricePaise)}</b></label>)}</fieldset>:<p className="mb-mentor-muted">Sessions coming soon.</p>}
 {session&&<div className="mb-mentor-book-action"><div><small>Session fee</small><strong>{fee(session.pricePaise)}</strong></div>{!preview&&session.booking_enabled!==true?<button className="mb-mentor-primary" disabled>Booking coming soon</button>:<Link className="mb-mentor-primary" href={route(preview,mentor.id,session.id,true)}>Select Date & Time <ArrowRight size={16}/></Link>}</div>}
 </aside>
 </div>
 {session&&<div className="mb-mentor-mobile-action"><div><strong>{fee(session.pricePaise)}</strong><small>{session.durationMinutes} min session</small></div>{!preview&&session.booking_enabled!==true?<button className="mb-mentor-primary" disabled>Booking coming soon</button>:<Link className="mb-mentor-primary" href={route(preview,mentor.id,session.id,true)}>Select Slot <ArrowRight size={15}/></Link>}</div>}
 </>
}
export default function MentorshipClient(){
 const params=useSearchParams(),preview=params.get("preview")==="1",id=params.get("mentor"),sessionId=params.get("session"),checkout=params.get("checkout")==="1",requestedTab=params.get("tab");
 const [realMentors,setRealMentors]=useState<Mentor[]>([]),[catalogLoading,setCatalogLoading]=useState(!preview),[catalogError,setCatalogError]=useState(""),[catalogRev,setCatalogRev]=useState(0);
 useEffect(()=>{if(preview)return;let alive=true;setCatalogLoading(true);setCatalogError("");async function load(){try{const all:CatalogRow[]=[];for(let page=1;page<=20;page++){const rows=await mentorRpc("student_mentor_catalog",{p_page:page});if(!Array.isArray(rows))throw Error("Catalogue unavailable.");all.push(...rows);if(rows.length<50)break;}const mapped=await Promise.all(all.map(async m=>({...m,photoUrl:await mentorPhoto(m.photo_path),experienceYears:m.experience_years,reviewCount:m.review_count,completedSessions:m.completed_sessions,rating:m.rating==null?undefined:Number(m.rating)})));if(alive){setRealMentors(mapped);void recordFeature("mentorship");}}catch{if(alive)setCatalogError("Could not load mentors. Please retry.");}finally{if(alive)setCatalogLoading(false);}}void load();return()=>{alive=false}},[preview,catalogRev]);
 const mentors=preview?previewMentors:realMentors;
 const [tab,setTab]=useState<"explore"|"sessions">(requestedTab==="sessions"?"sessions":"explore"),[query,setQuery]=useState(""),[subject,setSubject]=useState("all");
 useEffect(()=>{setTab(requestedTab==="sessions"?"sessions":"explore")},[requestedTab]);
 const subjects=useMemo(()=>Array.from(new Set(mentors.flatMap(m=>m.subjects))).sort(),[mentors]);
 const visible=mentors.filter(m=>(subject==="all"||m.subjects.length===0||m.subjects.includes(subject))&&[m.name,m.headline,...m.subjects,...m.expertise,...(m.qualifications||[])].filter(Boolean).join(" ").toLowerCase().includes(query.trim().toLowerCase()));
 useFilterMotion(".mb-mentor-grid",JSON.stringify([query,subject]),!catalogLoading&&!catalogError&&!id&&tab==="explore");
 const mentor=mentors.find(m=>m.id===id),session=mentor?.sessions.find(s=>s.id===sessionId);
 const [reviewRows,setReviewRows]=useState<Mentor["reviews"]>([]);useEffect(()=>{setReviewRows([]);if(preview||!id)return;let alive=true;void mentorRpc("student_mentor_reviews",{p_mentor_id:id,p_page:1}).then(rows=>{if(alive&&Array.isArray(rows))setReviewRows(rows.map(r=>({...r,text:r.text||""})));}).catch(()=>{});return()=>{alive=false}},[preview,id]);
 if(!preview&&catalogLoading&&requestedTab!=="sessions")return <section className="mb-mentor-wrap"><div className="mb-mentor-card mb-mentor-empty"><h2>Loading mentors…</h2></div></section>;
 if(!preview&&catalogError&&requestedTab!=="sessions")return <section className="mb-mentor-wrap"><div className="mb-mentor-card mb-mentor-empty"><h2>{catalogError}</h2><button className="mb-mentor-primary" onClick={()=>setCatalogRev(v=>v+1)}>Retry</button></div></section>;
 return <section className={"mb-mentor-wrap"+(mentor?(checkout?" mb-mentor-checkout":" mb-mentor-profile"):"")}>
 {preview&&<div className="mb-mentor-preview" role="note"><strong>Design preview</strong> · Sample profiles, prices and reviews. No real bookings. <Link href="/mentorship">Exit preview</Link></div>}
 {id?mentor?(checkout?(session?<MentorshipCheckout key={mentor.id+":"+session.id} mentor={mentor} session={session} preview={preview} backHref={route(preview,mentor.id,session.id)}/>:<div className="mb-mentor-card mb-mentor-empty"><h1>Session unavailable</h1><Link className="mb-mentor-primary" href={route(preview,mentor.id)}>Choose another session</Link></div>):<Profile key={mentor.id+":"+(sessionId||"")} mentor={preview?mentor:{...mentor,reviews:reviewRows}} preview={preview} initialSession={sessionId}/>):<div className="mb-mentor-card mb-mentor-empty"><UserRound size={30}/><h1>Mentor unavailable</h1><Link href={route(preview)} className="mb-mentor-primary">Back to Mentors</Link></div>:<>
 <h1 className="mb-mentor-title">Mentorship</h1>
 {tab==="explore"&&<section className="mb-mentor-hero"><div><small>YOUR PREPARATION PARTNER</small><h2>The right guidance changes everything.</h2><p>Connect with experienced mentors for personalised 1-to-1 guidance.</p></div><span aria-hidden="true"><GraduationCap size={58} strokeWidth={1.4}/></span></section>}
 <div className="mb-mentor-tabs" role="group" aria-label="Mentorship sections"><button type="button" aria-pressed={tab==="explore"} onClick={()=>setTab("explore")}>Explore Mentors</button><button type="button" aria-pressed={tab==="sessions"} onClick={()=>setTab("sessions")}>My Sessions</button></div>
 {tab==="explore"?<><div className="mb-mentor-toolbar"><SearchField className="mb-mentor-search" label="Search mentors" value={query} onChange={setQuery} placeholder="Search mentors or expertise…"/><select aria-label="Filter by subject" value={subject} onChange={e=>setSubject(e.target.value)}><option value="all">All subjects</option>{subjects.map(s=><option key={s} value={s}>{s}</option>)}</select></div>
 {(query||subject!=="all")&&<p className="mb-filter-count" aria-live="polite">{visible.length} matching mentors · <button type="button" className="mb-mentor-text-button" onClick={()=>{setSubject("all");setQuery("")}}>Reset</button></p>}
 {visible.length?<div className="mb-mentor-grid">{visible.map(m=><MentorCard key={m.id} mentor={m} preview={preview}/>)}</div>:<div className="mb-mentor-card mb-mentor-empty"><GraduationCap size={32}/><h2>{mentors.length?"No matching mentors":"Mentors coming soon"}</h2><p>{mentors.length?"Try another subject or search term.":"Published mentor profiles will appear here when available."}</p>{mentors.length>0&&<button className="mb-mentor-text-button" onClick={()=>{setSubject("all");setQuery("")}}>Clear filters</button>}</div>}</>:<MentorshipSessions preview={preview} emptyPreview={params.get("empty")==="1"} onExplore={()=>{setQuery("");setSubject("all");setTab("explore")}} checkoutHref={(mentor,session)=>route(preview,mentor,session,true)}/>}
 </>}
 </section>
}
