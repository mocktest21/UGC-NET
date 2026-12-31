import Link from "next/link";
import {ArrowRight,PlayCircle,Zap,ClipboardList,BarChart3,Bookmark} from "lucide-react";
import s from "./landing-hero.module.css";

const points=[{x:44,y:176,label:"Begin"},{x:218,y:150,label:"Practise"},{x:400,y:112,label:"Analyse"},{x:580,y:73,label:"Improve"}];
const features=[{label:"Smart Quiz",Icon:Zap},{label:"Mock Tests & PYQs",Icon:ClipboardList},{label:"Performance Analysis",Icon:BarChart3},{label:"Personal Notebook",Icon:Bookmark}];
export default function LandingHero(){
 return <section className={s.hero} aria-labelledby="landing-hero-title">
  <div className={s.copy}>
   <p className={s.tagline}>A Buddy for Every Attempt.</p>
   <h1 id="landing-hero-title">Every attempt.<br/>Closer to <span className={s.highlight}>selection.<svg viewBox="0 0 250 14" preserveAspectRatio="none" aria-hidden="true"><path d="M3 10Q124 -4 247 7" pathLength="1" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round"/></svg></span></h1>
   <p className={s.lead}>Personalised mock tests, PYQs and performance insights.<br className={s.desktopBreak}/> Everything you need to prepare smarter.</p>
   <div className={s.actions}>
    <Link href="/signup" className={s.primary}>Start preparing for free <span><ArrowRight size={19} aria-hidden="true"/></span></Link>
    <a href="#sample" className={s.secondary}><PlayCircle size={18} aria-hidden="true"/> Try a free quiz</a>
   </div>
  </div>
  <div className={s.journey}>
   <svg className={s.desktopCurve} viewBox="0 0 840 214" role="img" aria-label="Illustrative preparation journey: Begin, Practise, Analyse, Improve, Your goal">
    <defs><linearGradient id="mb-hero-area" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#818cf8" stopOpacity=".22"/><stop offset="1" stopColor="#818cf8" stopOpacity="0"/></linearGradient><linearGradient id="mb-hero-line"><stop stopColor="#818cf8"/><stop offset=".78" stopColor="#4f46e5"/><stop offset="1" stopColor="#d97706"/></linearGradient></defs>
    <path className={s.area} d="M44 176C125 176 155 156 218 150S335 135 400 112S523 93 580 73S685 43 793 36V214H44Z" fill="url(#mb-hero-area)"/>
    <path d="M44 176C125 176 155 156 218 150S335 135 400 112S523 93 580 73S685 43 793 36" fill="none" stroke="#d5dcfa" strokeWidth="3" strokeLinecap="round"/>
    <path className={s.line} d="M44 176C125 176 155 156 218 150S335 135 400 112S523 93 580 73S685 43 793 36" pathLength="1" fill="none" stroke="url(#mb-hero-line)" strokeWidth="3.5" strokeLinecap="round"/>
    {points.map((p,i)=><g key={p.label} className={s.milestone} style={{animationDelay:(.6+i*.66)+"s"}}><circle cx={p.x} cy={p.y} r="10" fill="white" stroke="#c7d2fe" strokeWidth="2"/><circle cx={p.x} cy={p.y} r="4.5" fill="#4f46e5"/><text x={p.x} y={p.y-22} textAnchor="middle">{p.label}</text></g>)}
    <g className={s.goal}><circle className={s.halo} cx="793" cy="36" r="22" fill="#fcd34d" opacity=".3"/><circle cx="793" cy="36" r="15" fill="#fcd34d"/><path d="M788 44V27m0 1h12l-3 5 3 5h-12" fill="none" stroke="#713f12" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/><text x="793" y="70" textAnchor="middle" className={s.goalText}>Your goal</text></g>
   </svg>
   <svg className={s.mobileCurve} viewBox="0 0 350 134" role="img" aria-label="Illustrative preparation journey: Begin, Practise, Analyse, Improve, Your goal">
    <defs><linearGradient id="mb-hero-mobile-area" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#818cf8" stopOpacity=".22"/><stop offset="1" stopColor="#818cf8" stopOpacity="0"/></linearGradient><linearGradient id="mb-hero-mobile-line"><stop stopColor="#818cf8"/><stop offset=".78" stopColor="#4f46e5"/><stop offset="1" stopColor="#d97706"/></linearGradient></defs>
    <path className={s.area} d="M25 109C57 109 78 99 100 94S151 80 175 69S225 54 250 43S300 29 325 20V134H25Z" fill="url(#mb-hero-mobile-area)"/>
    <path d="M25 109C57 109 78 99 100 94S151 80 175 69S225 54 250 43S300 29 325 20" fill="none" stroke="#d5dcfa" strokeWidth="2.5"/>
    <path className={s.line} d="M25 109C57 109 78 99 100 94S151 80 175 69S225 54 250 43S300 29 325 20" pathLength="1" fill="none" stroke="url(#mb-hero-mobile-line)" strokeWidth="2.7" strokeLinecap="round"/>
    {[{x:25,y:109,label:"Begin"},{x:100,y:94,label:"Practise"},{x:175,y:69,label:"Analyse"},{x:250,y:43,label:"Improve"}].map((p,i)=><g key={p.label} className={s.milestone} style={{animationDelay:(.6+i*.66)+"s"}}><circle cx={p.x} cy={p.y} r="7" fill="white" stroke="#c7d2fe" strokeWidth="1.5"/><circle cx={p.x} cy={p.y} r="3" fill="#4f46e5"/><text x={p.x} y={p.y-15} textAnchor="middle">{p.label}</text></g>)}
    <g className={s.goal}><circle className={s.halo} cx="325" cy="20" r="16" fill="#fcd34d" opacity=".3"/><circle cx="325" cy="20" r="11" fill="#fcd34d"/><path d="M322 26V14m0 1h8l-2 3 2 3h-8" fill="none" stroke="#713f12" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/><text x="325" y="45" textAnchor="middle" className={s.goalText}>Goal</text></g>
   </svg>
  </div>
  <div className={s.strip}><div className={s.stripInner}>{features.map(({label,Icon})=><span key={label}><Icon size={19} aria-hidden="true"/>{label}</span>)}</div></div>
 </section>
}
