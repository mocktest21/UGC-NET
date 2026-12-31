"use client";
import {useEffect,useState} from "react";
import {Check,Pause,Play} from "lucide-react";
import s from "./auth-redesign.module.css";
const steps=[["Choose your exam","Set your preparation goal"],["Practise your way","Create tests that suit you"],["Understand your progress","Discover strengths and weak areas"],["Get closer to success","Improve with every attempt"]];
export default function SignupJourney(){
 const [active,setActive]=useState(0),[paused,setPaused]=useState(false),[hover,setHover]=useState(false),[focus,setFocus]=useState(false),[enabled,setEnabled]=useState(false);
 useEffect(()=>{const wide=window.matchMedia("(min-width: 901px)"),motion=window.matchMedia("(prefers-reduced-motion: reduce)");const sync=()=>setEnabled(wide.matches&&!motion.matches&&!document.hidden);sync();wide.addEventListener("change",sync);motion.addEventListener("change",sync);document.addEventListener("visibilitychange",sync);return()=>{wide.removeEventListener("change",sync);motion.removeEventListener("change",sync);document.removeEventListener("visibilitychange",sync)}},[]);
 useEffect(()=>{if(!enabled||paused||hover||focus)return;const timer=window.setTimeout(()=>setActive(v=>(v+1)%steps.length),2200);return()=>window.clearTimeout(timer)},[active,enabled,paused,hover,focus]);
 return <section className={s.signupJourney} aria-label="Illustrative preparation journey" onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)} onFocusCapture={()=>setFocus(true)} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setFocus(false)}}>
 <div className={s.signupJourneyHead}><strong>Your preparation journey</strong>{enabled&&<button type="button" aria-label={paused?"Play journey":"Pause journey"} onClick={()=>setPaused(v=>!v)}>{paused?<Play size={16}/>:<Pause size={16}/>}</button>}</div>
 <div className={s.signupJourneyList}>{steps.map(([title,detail],i)=><button key={title} type="button" className={s.signupJourneyStep} aria-pressed={active===i} data-done={i<active} onClick={()=>setActive(i)}><span>{i<active?<Check size={18} aria-hidden="true"/>:i+1}</span><span><strong>{title}</strong><small>{detail}</small></span>{i<active&&<Check size={18} className={s.signupJourneyDone} aria-hidden="true"/>}</button>)}</div>
 </section>;
}
