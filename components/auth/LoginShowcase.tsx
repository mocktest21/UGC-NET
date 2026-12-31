"use client";

import {useEffect,useState} from "react";
import {ArrowRight,BookMarked,Check,ChevronLeft,ChevronRight,Pause,Play,RotateCcw,Target,TrendingUp,Zap} from "lucide-react";
import s from "./auth-redesign.module.css";

const slides=[
 {name:"Performance Analysis",title:"See your progress.",description:"Understand your performance and identify what to practise next."},
 {name:"Smart Quiz",title:"Make practice a habit.",description:"Start small and build confidence with focused questions."},
 {name:"Build a Test",title:"Prepare your way.",description:"Choose the units, questions and time that suit your goals."},
 {name:"Personal Notebook",title:"Turn mistakes into strengths.",description:"Revisit, revise and move forward with greater confidence."},
] as const;

export default function LoginShowcase(){
 const [active,setActive]=useState(0);
 const [paused,setPaused]=useState(false);
 const [hover,setHover]=useState(false);
 const [focused,setFocused]=useState(false);
 const [desktop,setDesktop]=useState(false);
 const [reduced,setReduced]=useState(false);
 const [visible,setVisible]=useState(true);
 useEffect(()=>{
  const wide=window.matchMedia("(min-width: 901px)"),motion=window.matchMedia("(prefers-reduced-motion: reduce)");
  const sync=()=>{setDesktop(wide.matches);setReduced(motion.matches);};
  const visibility=()=>setVisible(!document.hidden);
  sync();visibility();wide.addEventListener("change",sync);motion.addEventListener("change",sync);document.addEventListener("visibilitychange",visibility);
  return()=>{wide.removeEventListener("change",sync);motion.removeEventListener("change",sync);document.removeEventListener("visibilitychange",visibility);};
 },[]);
 useEffect(()=>{
  if(!desktop||reduced||paused||hover||focused||!visible)return;
  const timer=window.setTimeout(()=>setActive(n=>(n+1)%slides.length),5500);
  return()=>window.clearTimeout(timer);
 },[active,desktop,reduced,paused,hover,focused,visible]);
 const move=(n:number)=>setActive((n+slides.length)%slides.length);
 const slide=slides[active];
 return <section className={s.showcase} aria-label="Mock Buddy feature preview" onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)} onFocusCapture={()=>setFocused(true)} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setFocused(false);}}>
  <div key={active} className={s.showcaseSlide} data-testid="login-feature-slide">
   <div className={s.showcaseCard}>
    <div className={s.showcaseCardHead}><strong>{slide.name}</strong><span>Illustrative preview</span></div>
    {active===0&&<>
      <p className={s.chartLabel}>Accuracy over time</p>
      <div className={s.chartValue}>84% <TrendingUp size={23} aria-hidden="true"/></div>
      <svg className={s.loginChart} viewBox="0 0 340 145" role="img" aria-label="Illustrative accuracy trend increasing over three attempts to 84 percent. Not actual student data.">
       <defs><linearGradient id="mb-login-chart-fill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#6366f1" stopOpacity=".2"/><stop offset="1" stopColor="#6366f1" stopOpacity=".01"/></linearGradient></defs>
       <path d="M10 25H330M10 65H330M10 105H330" stroke="#e2e8f0" strokeDasharray="4 5"/>
       <path className={s.chartArea} d="M10 115C40 114 50 91 75 96S120 65 150 72S190 46 225 49S285 17 330 13V125H10Z" fill="url(#mb-login-chart-fill)"/>
       <path className={s.chartCurve} d="M10 115C40 114 50 91 75 96S120 65 150 72S190 46 225 49S285 17 330 13" stroke="#4f46e5" strokeWidth="3.5" strokeLinecap="round" fill="none" pathLength="1"/>
       <circle className={s.chartArea} cx="330" cy="13" r="5" fill="#4f46e5" stroke="white" strokeWidth="2"/>
       <g fontSize="10" fill="#64748b"><text x="10" y="141">Attempt 1</text><text x="145" y="141">Attempt 2</text><text x="278" y="141">Attempt 3</text></g>
      </svg>
    </>}
    {active===1&&<div className={s.showcaseContent}>
      <div className={s.miniHero}><strong>Small steps. Big goals.</strong><span>Choose your next practice session</span></div>
      <div className={s.miniColumns}>{[10,20].map(n=><div className={s.miniTile} key={n}><strong>{n}</strong><span>Questions <ArrowRight size={15} aria-hidden="true"/></span></div>)}</div>
      <div className={s.miniNote}><Zap size={16} aria-hidden="true"/> Build your daily practice habit</div>
    </div>}
    {active===2&&<div className={s.showcaseContent}>
      <p className={s.chartLabel}>Choose your units</p>
      <div className={s.miniUnits}>{["Teaching","Research","Communication","Reasoning"].map((unit,i)=><span key={unit} data-selected={i!==2}>{i!==2&&<Check size={13} aria-hidden="true"/>}{unit}</span>)}</div>
      <p className={s.chartLabel}>Test settings</p>
      <div className={s.miniColumns}><div className={s.miniTile}><strong>25</strong><span>Questions</span></div><div className={s.miniTile}><strong>30 min</strong><span>Duration</span></div></div>
      <div className={s.miniAction}>Create practice test <ArrowRight size={15} aria-hidden="true"/></div>
    </div>}
    {active===3&&<div className={s.showcaseContent}>
      {[{Icon:BookMarked,title:"Saved questions",detail:"Revisit important concepts"},{Icon:RotateCcw,title:"Review mistakes",detail:"Learn from previous attempts"},{Icon:Target,title:"Targeted revision",detail:"Strengthen your weak areas"}].map(({Icon,title,detail})=><div className={s.miniNotebook} key={title}><span><Icon size={20} aria-hidden="true"/></span><div><strong>{title}</strong><small>{detail}</small></div></div>)}
    </div>}
   </div>
   <h3>{slide.title}</h3><p>{slide.description}</p>
  </div>
  <div className={s.showcaseControls}>
   <button type="button" onClick={()=>move(active-1)} aria-label="Previous feature"><ChevronLeft size={20} aria-hidden="true"/></button>
   <div className={s.showcaseDots}>{slides.map((item,i)=><button key={item.name} type="button" aria-label={item.name} aria-pressed={active===i} onClick={()=>move(i)}><span/></button>)}</div>
   <button type="button" onClick={()=>move(active+1)} aria-label="Next feature"><ChevronRight size={20} aria-hidden="true"/></button>
   {!reduced&&<button type="button" onClick={()=>setPaused(v=>!v)} aria-label={paused?"Play slideshow":"Pause slideshow"}>{paused?<Play size={17} aria-hidden="true"/>:<Pause size={17} aria-hidden="true"/>}</button>}
  </div>
 </section>;
}
