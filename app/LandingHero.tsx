import Link from "next/link";
import { ArrowRight, ClipboardList, BarChart3, TrendingUp, Flag } from "lucide-react";
import s from "./landing-hero.module.css";

const steps = [
 { title: "Practise", description: "Build exam confidence", Icon: ClipboardList, className: s.stepOne },
 { title: "Understand", description: "Know your performance", Icon: BarChart3, className: s.stepTwo },
 { title: "Improve", description: "Turn mistakes into progress", Icon: TrendingUp, className: s.stepThree },
 { title: "Your goal", description: "Move towards selection", Icon: Flag, className: s.stepFour },
];
const route = "M0 76C110 76 175 57 267 54S440 29 533 26S720 4 800 4";

export default function LandingHero() {
 return (
  <section className={s.hero} aria-labelledby="landing-hero-title">
   <div className={s.ambient} aria-hidden="true"/>
   <div className={s.orbit} aria-hidden="true"/>
   <div className={s.orbit+" "+s.orbitTwo} aria-hidden="true"/>
   <div className={s.orbit+" "+s.orbitThree} aria-hidden="true"/>
   <div className={s.copy}>
    <p className={s.tagline}>A Buddy for Every Attempt.</p>
    <h1 id="landing-hero-title">
     <span className={s.reveal}>Beyond mock tests.</span>
     <em className={s.reveal+" "+s.highlight}>Towards selection.
      <svg viewBox="0 0 450 18" preserveAspectRatio="none" aria-hidden="true">
       <path d="M5 12Q210 -1 445 8" pathLength="1" fill="none" stroke="#c99b52" strokeWidth="2.5" strokeLinecap="round"/>
      </svg>
     </em>
    </h1>
    <p className={s.lead}>Practise for your dream exam with personalised mock tests,<br className={s.desktopBreak}/> previous year questions and insights that help you improve.</p>
    <div className={s.actions}>
     <Link href="/signup" className={s.primary}>Start preparing for free <span><ArrowRight size={19} aria-hidden="true"/></span></Link>
    </div>
   </div>
   <div className={s.journey} role="list" aria-label="Your preparation journey">
    <svg className={s.route} viewBox="0 0 800 100" preserveAspectRatio="none" aria-hidden="true">
     <defs><linearGradient id="mb-a9-route"><stop stopColor="#c7d2fe"/><stop offset=".7" stopColor="#4f46e5"/><stop offset="1" stopColor="#c99b42"/></linearGradient></defs>
     <path d={route} fill="none" stroke="#dfe2fa" strokeWidth="3" vectorEffect="non-scaling-stroke"/>
     <path className={s.draw} d={route} fill="none" stroke="url(#mb-a9-route)" strokeWidth="3" pathLength="1" vectorEffect="non-scaling-stroke"/>
     <path className={s.light} d={route} fill="none" stroke="#fff" strokeWidth="3" pathLength="1" vectorEffect="non-scaling-stroke"/>
    </svg>
    {steps.map(({title,description,Icon,className})=>(
     <div key={title} className={s.step+" "+className} role="listitem">
      <div className={s.bubble}><Icon aria-hidden="true"/></div>
      <strong>{title}</strong>
      <small>{description}</small>
     </div>
    ))}
   </div>
  </section>
 );
}
