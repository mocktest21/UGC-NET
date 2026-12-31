import MockBuddyLogo from "@/components/brand/BrandLogo";
import {publicMetadata} from "../seo-content";
import Link from "next/link";
import {ArrowUpRight,ArrowRight,Headset,House,HeartHandshake,MessageCircle,Mail,Send,Instagram,CircleHelp,Settings,MessageSquare} from "lucide-react";
import "./contact.css";

export const metadata=publicMetadata("Contact Mock Buddy","Contact Mock Buddy for help with competitive exam preparation, account access and platform support.","/contact");

function BrandLogo({brand}:{brand:"instagram"|"telegram"|"whatsapp"|"gmail"}){
 if(brand==="instagram")return <svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="ig-gradient" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#FFB13D"/><stop offset=".48" stopColor="#E1306C"/><stop offset="1" stopColor="#833AB4"/></linearGradient></defs><rect x="7" y="7" width="34" height="34" rx="10" fill="none" stroke="url(#ig-gradient)" strokeWidth="3.5"/><circle cx="24" cy="24" r="8" fill="none" stroke="url(#ig-gradient)" strokeWidth="3.5"/><circle cx="34" cy="14" r="2.4" fill="#E1306C"/></svg>;
 if(brand==="telegram")return <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21" fill="#229ED9"/><path d="m10.5 23 25-9.6c1.2-.4 2.2.3 1.8 2l-4.3 20.2c-.3 1.5-1.2 1.9-2.5 1.1l-7-5.2-3.4 3.3c-.4.4-.8.8-1.6.8l.5-7.2 13.1-11.8c.6-.5-.1-.8-.8-.4L15.1 26l-6.8-2.1c-1.5-.5-1.5-1.5 2.2-2.9Z" fill="#fff"/></svg>;
 if(brand==="whatsapp")return <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#25D366" d="M24 4a19.4 19.4 0 0 0-16.7 29.3L5 43l10-2.2A19.5 19.5 0 1 0 24 4Z"/><path fill="#fff" d="M24 8a15.5 15.5 0 0 0-13.2 23.7l.5.8-1.4 5.1 5.3-1.4.8.5A15.5 15.5 0 1 0 24 8Zm8.8 22.1c-.4 1.1-2.2 2.1-3.1 2.2-.8.1-1.8.2-2.9-.2-.7-.2-1.6-.5-2.7-1-4.7-2-7.8-6.8-8-7.1-.2-.3-1.9-2.5-1.9-4.8s1.2-3.4 1.7-3.9c.4-.4.9-.5 1.2-.5h.9c.3 0 .7-.1 1 .8.4.9 1.3 3.2 1.4 3.4.1.2.2.5 0 .8-.1.3-.2.5-.5.8-.2.3-.5.6-.7.8-.2.2-.5.5-.2 1 .3.5 1.3 2.1 2.8 3.4 1.9 1.7 3.5 2.2 4 2.4.5.2.8.2 1.1-.2.3-.4 1.2-1.4 1.5-1.9.3-.5.6-.4 1-.2.4.2 2.7 1.3 3.2 1.5.5.2.8.4.9.6.1.2.1 1.2-.3 2.3Z"/></svg>;
 return <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 36V12l18 14L42 12v24" fill="none" stroke="#4285F4" strokeWidth="5" strokeLinejoin="round"/><path d="M6 12 24 26 42 12" fill="none" stroke="#EA4335" strokeWidth="5" strokeLinejoin="round"/><path d="M6 12v24" stroke="#34A853" strokeWidth="5"/><path d="M42 12v24" stroke="#FBBC04" strokeWidth="5"/></svg>;
}

// Configure only verified official contact destinations before launch.
const contacts=[
 {name:"WhatsApp",tag:"PERSONAL SUPPORT",detail:"Need help with your account, mock tests or preparation?",cta:"Chat with Us",brand:"whatsapp" as const,Icon:MessageCircle,href:""},
 {name:"Email",tag:"DETAILED ASSISTANCE",detail:"Share detailed queries, technical issues and suggestions.",cta:"Write to Us",brand:"gmail" as const,Icon:Mail,href:""},
 {name:"Telegram",tag:"STUDENT COMMUNITY",detail:"Stay connected with preparation updates and announcements.",cta:"Join Community",brand:"telegram" as const,Icon:Send,href:""},
 {name:"Instagram",tag:"STAY CONNECTED",detail:"Discover exam tips and Mock Buddy content.",cta:"Follow Mock Buddy",brand:"instagram" as const,Icon:Instagram,href:""}
];
function SupportIllustration(){return <svg className="mb-contact-mascot" viewBox="0 0 240 225" aria-hidden="true">
 <circle cx="120" cy="110" r="91" fill="#302561"/><circle cx="120" cy="110" r="70" fill="#423775"/><ellipse cx="120" cy="204" rx="61" ry="9" fill="#18123d" opacity=".5"/>
 <rect x="90" y="137" width="60" height="62" rx="23" fill="#7566b3"/><rect x="75" y="149" width="17" height="36" rx="8" fill="#b2a4ff" transform="rotate(23 83 168)"/><rect x="148" y="145" width="17" height="36" rx="8" fill="#b2a4ff" transform="rotate(-35 156 165)"/><rect x="98" y="187" width="18" height="17" rx="6" fill="#e9e3ff"/><rect x="126" y="187" width="18" height="17" rx="6" fill="#e9e3ff"/>
 <path d="M64 102V80a56 56 0 0 1 112 0v22" fill="none" stroke="#b2a4ff" strokeWidth="10" strokeLinecap="round"/><rect x="72" y="53" width="96" height="88" rx="33" fill="#e9e3ff"/><rect x="84" y="67" width="72" height="59" rx="23" fill="#211b50"/>
 <path d="M96 103V87l12 11 12-11 12 11 12-11v16" stroke="#e9e3ff" fill="none" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/><path d="M110 110q10 9 20 0" stroke="#b2a4ff" strokeWidth="3.5" fill="none" strokeLinecap="round"/>
 <rect x="57" y="86" width="22" height="39" rx="10" fill="#7566b3"/><rect x="161" y="86" width="22" height="39" rx="10" fill="#7566b3"/><path d="M172 119q-4 24-35 25" stroke="#b2a4ff" strokeWidth="5" fill="none" strokeLinecap="round"/><rect x="126" y="138" width="19" height="11" rx="5" fill="#e9e3ff"/><path d="M110 156l10 8 10-8v19h-20z" fill="#e9e3ff"/>
 <rect x="8" y="33" width="48" height="34" rx="10" fill="#7566b3"/><path d="M35 63l13 13V63" fill="#7566b3"/>{[20,32,44].map(x=><circle key={x} cx={x} cy="50" r="3" fill="#fff"/>)}<rect x="182" y="43" width="49" height="34" rx="10" fill="#e9e3ff"/><path d="M194 59l8 8 17-16" stroke="#4338ca" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
 </svg>}
export default function Contact(){
 return <div className="mb-contact-page">
  <header className="mb-contact-header"><Link href="/dashboard" className="mb-contact-brand"><MockBuddyLogo tone="dark" size="nav"/></Link><Link href="/dashboard" className="mb-contact-home"><House size={17}/><span>Back to Home</span></Link></header>
  <main className="mb-contact-main">
   <div className="mb-contact-heading"><h1>Contact Us</h1><p>We're here to make your preparation journey smoother.</p></div>
   <div className="mb-contact-layout">
    <aside className="mb-contact-support"><div><span className="mb-contact-kicker"><Headset size={16}/> MOCK BUDDY SUPPORT</span><h2>Need a hand? We've got you.</h2><p>Every question matters. Connect with us whenever you need help.</p></div><SupportIllustration/><div className="mb-contact-topics">{[{Icon:CircleHelp,label:"General Enquiries"},{Icon:Settings,label:"Technical Assistance"},{Icon:MessageSquare,label:"Feedback & Suggestions"}].map(({Icon,label})=><div key={label}><span><Icon size={17}/></span>{label}</div>)}<small>Your preparation partner, Team Mock Buddy</small></div></aside>
    <section className="mb-contact-grid" aria-label="Contact channels">{contacts.map(({name,tag,detail,cta,brand,Icon,href})=><article className={"mb-contact-card "+brand} key={brand}>
      <div className="mb-contact-card-head"><Icon className="mb-contact-watermark" size={100} aria-hidden="true"/><div className="mb-contact-logo-row"><span className="mb-contact-logo"><BrandLogo brand={brand}/></span><span className="mb-contact-arrow"><ArrowUpRight size={17}/></span></div><div className="mb-contact-card-title"><small>{tag}</small><h2>{name}</h2></div></div>
      <div className="mb-contact-card-body"><p>{detail}</p>{href?<a className="mb-contact-cta" href={href} target={href.startsWith("https:")?"_blank":undefined} rel={href.startsWith("https:")?"noopener noreferrer":undefined}><Icon size={16}/>{cta}<ArrowRight size={16}/></a>:<div className="mb-contact-cta mb-contact-cta-pending" aria-label={name+" channel not available yet"}><Icon size={16}/><span>{cta}</span><ArrowRight size={16}/></div>}{!href&&<small className="mb-contact-pending">Coming soon</small>}</div>
    </article>)}</section>
   </div>
   <div className="mb-contact-feedback"><span><HeartHandshake size={24}/></span><div><strong>Help us make Mock Buddy better.</strong><p>Your suggestions help shape a better learning experience.</p></div></div>
   <p className="mb-contact-notice">Official contact channels are not available yet. Verified contact details will be added before launch.</p>
  </main>
  <footer className="mb-contact-footer"><MockBuddyLogo tone="white" size="footer"/><span>A Buddy for Every Attempt.</span></footer>
 </div>;
}
