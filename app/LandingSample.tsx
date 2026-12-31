"use client";
import BrandLogo from "@/components/brand/BrandLogo";


import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight, Check, CheckCircle2, CircleHelp, RotateCcw, X, Bookmark, BookOpen } from "lucide-react";
import s from "./landing-v2.module.css";

const questions=[
 {unit:"Teaching aptitude",question:"Which approach best supports active learning?",options:["Only listening to lectures","Discussing and applying concepts","Memorising every definition","Avoiding feedback"],correct:1,explanation:"Active learning involves learners in meaningful activities such as discussion, problem-solving and applying what they learn."},
 {unit:"Research aptitude",question:"Which sampling method gives every member of a population an equal chance of selection?",options:["Convenience sampling","Snowball sampling","Simple random sampling","Purposive sampling"],correct:2,explanation:"In simple random sampling, each population member has an equal probability of being selected."},
 {unit:"Communication",question:"What is the main purpose of feedback in communication?",options:["To confirm how a message was understood","To make the message longer","To remove the receiver","To replace the communication channel"],correct:0,explanation:"Feedback helps the sender understand how the receiver interpreted the message."}
];

export function SampleQuiz(){
 const [index,setIndex]=useState(0);
 const [selected,setSelected]=useState<number|null>(null);
 const [answers,setAnswers]=useState<number[]>([]);
 const [saved,setSaved]=useState<number[]>([]);
 const [finished,setFinished]=useState(false);
 const heading=useRef<HTMLHeadingElement>(null);
 const interacted=useRef(false);
 const checked=answers.length>index;
 const q=questions[index];
 const score=answers.filter((answer,i)=>answer===questions[i].correct).length;
 useEffect(()=>{if(interacted.current)heading.current?.focus({preventScroll:true});},[index,finished]);
 function next(){interacted.current=true;if(index===questions.length-1)setFinished(true);else{setIndex(i=>i+1);setSelected(null);}}
 function restart(){interacted.current=true;setIndex(0);setSelected(null);setAnswers([]);setSaved([]);setFinished(false);}
 return <div className={s.quiz}>
  <div className={s.quizTop}><div className={s.quizBrand}><BrandLogo compact size="symbol"/><div><strong>Mini practice</strong><small>UGC NET · Paper 1</small></div></div><span className={s.sampleLabel}>Free sample</span></div>
  <div className={s.quizProgress} aria-hidden="true">{questions.map((_,i)=><span key={i} data-active={finished||i<=index}/>)}</div>
  {finished?<div className={s.quizResult}><div className={s.resultIcon}><CheckCircle2 size={32} aria-hidden="true"/></div><h2 ref={heading} tabIndex={-1}>First practice complete!</h2><p>You answered {score} of {questions.length} correctly.</p><div className={s.resultStats}><div><strong>{score}/{questions.length}</strong><span>Correct</span></div><div><strong>{questions.length-score}</strong><span>To revisit</span></div><div><strong>{saved.length}</strong><span>Saved here</span></div></div><p className={s.sampleNote}>In your account, use your test history and notebook to guide revision. This sample stays on this page.</p><Link href="/signup" className={s.quizPrimary}>Start my preparation <ArrowRight size={17}/></Link><button type="button" className={s.restart} onClick={restart}><RotateCcw size={16}/> Try again</button></div>:<div className={s.quizBody}>
   <div className={s.questionMeta}><span>{q.unit}</span><span>Question {index+1} of {questions.length}</span></div>
   <h2 ref={heading} tabIndex={-1}>{q.question}</h2>
   <fieldset className={s.options}><legend className={s.srOnly}>Choose one answer</legend>{q.options.map((option,i)=><label key={option} className={s.option} data-selected={selected===i} data-result={checked?(i===q.correct?"correct":i===selected?"wrong":"neutral"):undefined}><input type="radio" name={"sample-"+index} checked={selected===i} disabled={checked} onChange={()=>setSelected(i)}/><span className={s.optionLetter}>{String.fromCharCode(65+i)}</span><span>{option}</span>{checked&&i===q.correct?<Check size={18} aria-label="Correct answer"/>:checked&&i===selected?<X size={18} aria-label="Incorrect answer"/>:null}</label>)}</fieldset>
   {checked&&<div className={s.feedback} data-correct={selected===q.correct} role="status"><strong>{selected===q.correct?"That's correct.":"A useful learning moment."}</strong><p>{q.explanation}</p></div>}
   <div className={s.quizActions}><button type="button" className={s.save} aria-pressed={saved.includes(index)} onClick={()=>setSaved(v=>v.includes(index)?v.filter(i=>i!==index):[...v,index])}><Bookmark size={17} fill={saved.includes(index)?"currentColor":"none"} aria-hidden="true"/>{saved.includes(index)?"Saved":"Save"}</button>{checked?<button type="button" className={s.quizPrimary} onClick={next}>{index===questions.length-1?"See result":"Next question"}<ArrowRight size={17}/></button>:<button type="button" className={s.quizPrimary} disabled={selected===null} onClick={()=>{if(selected!==null)setAnswers(a=>[...a,selected]);}}>Check answer <ArrowRight size={17}/></button>}</div>
  </div>}
  <div className={s.quizFooter}><CircleHelp size={15} aria-hidden="true"/> Original sample questions · No account needed</div>
 </div>;
}

// Landing-only motion: reveal once, keep content visible before hydration, and respect motion preferences.
export function LandingMotion(){
 useEffect(()=>{
  const root=document.getElementById("mb-landing-v2");if(!root)return;
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
  if(reduced.matches)return;
  const nodes=Array.from(root.querySelectorAll<HTMLElement>("[data-reveal], #exams > div:first-child, #exams > div:last-child, #faq details"));
  const mobile=window.matchMedia("(max-width: 767px), (hover: none) and (pointer: coarse)").matches;
  // Start mobile motion just before entry; don't restart or flash already visible content.
  const obs="IntersectionObserver" in window?new IntersectionObserver(entries=>{
   entries.forEach(e=>{
    if(!e.isIntersecting)return;
    const deepInView=e.boundingClientRect.top<window.innerHeight*.55;
    if(!mobile||!deepInView)e.target.setAttribute("data-entered","true");
    obs?.unobserve(e.target);
   });
  },{threshold:mobile ? 0.01 : 0.08,rootMargin:mobile?"0px 0px 72px 0px":"0px"}):null;
  nodes.forEach(el=>{if(el.getBoundingClientRect().top>=window.innerHeight)obs?.observe(el)});
  const fine=window.matchMedia("(hover: hover) and (pointer: fine)");
  const tiltTargets=Array.from(root.querySelectorAll<HTMLElement>("[data-mb-tilt]"));
  const cleanup=tiltTargets.map(el=>{
   let raf=0;
   function reset(){cancelAnimationFrame(raf);el.style.removeProperty("--mb-rx");el.style.removeProperty("--mb-ry")}
   function move(e:PointerEvent){
    if(e.pointerType!=="mouse"||!fine.matches||reduced.matches){reset();return}
    const rect=el.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    const x=Math.max(-1,Math.min(1,(e.clientX-rect.left)/rect.width*2-1)),y=Math.max(-1,Math.min(1,(e.clientY-rect.top)/rect.height*2-1));
    cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{el.style.setProperty("--mb-rx",(-y*3).toFixed(2)+"deg");el.style.setProperty("--mb-ry",(x*3).toFixed(2)+"deg")})
   }
   el.addEventListener("pointermove",move,{passive:true});el.addEventListener("pointerleave",reset);el.addEventListener("pointercancel",reset);reduced.addEventListener("change",reset);fine.addEventListener("change",reset);
   return()=>{reset();el.removeEventListener("pointermove",move);el.removeEventListener("pointerleave",reset);el.removeEventListener("pointercancel",reset);reduced.removeEventListener("change",reset);fine.removeEventListener("change",reset)}
  });
  return()=>{obs?.disconnect();nodes.forEach(el=>el.removeAttribute("data-entered"));cleanup.forEach(fn=>fn())};
 },[]);
 return null;
}
