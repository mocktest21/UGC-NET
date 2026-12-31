"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, MessageCircle, Plus } from "lucide-react";
import s from "./landing-v2.module.css";

const faqs=[
 {q:"Is Mock Buddy free?",a:"Currently available student features are free during launch."},
 {q:"Which exams are available?",a:"Explore the exam catalogue for available exams and subjects."},
 {q:"Can I customise my tests?",a:"Choose your units, question count and duration, subject to available questions."},
 {q:"How can I improve my performance?",a:"Analyse your results, review mistakes and practise weak areas."},
 {q:"Can I connect with a mentor?",a:"Yes, subject to mentor and session availability."},
 {q:"Can I prepare on my phone?",a:"Yes. Mock Buddy supports phones, tablets and computers."}
];

export default function LandingFaq(){
 const [active,setActive]=useState<number|null>(null);
 return <section className={s.editorialFaq} id="faq" aria-labelledby="mb-faq-heading">
  <div className={`${s.wrap} ${s.editorialFaqGrid}`}>
   <div className={s.editorialFaqHeading} data-reveal>
    <span className={s.kicker}>Before you begin</span>
    <h2 id="mb-faq-heading">A little more clarity.<em>A lot more confidence.</em></h2>
   </div>
   <div className={s.editorialFaqQuestions} data-reveal>
    {faqs.map(({q,a},i)=>{
     const open=active===i;
     const answerId=`mb-faq-answer-${i+1}`;
     return <div className={s.editorialFaqItem} key={q}>
      <button type="button" className={s.editorialFaqButton} aria-expanded={open} aria-controls={answerId} onClick={()=>setActive(v=>v===i?null:i)}>
       <span className={s.editorialFaqNumber} aria-hidden="true">{String(i+1).padStart(2,"0")}</span>
       <span className={s.editorialFaqQuestion}>{q}</span>
       <Plus aria-hidden="true"/>
      </button>
      <div id={answerId} className={s.editorialFaqAnswer} data-open={open?"true":"false"} aria-hidden={!open}><div className={s.editorialFaqAnswerInner}><p>{a}</p></div></div>
     </div>
    })}
   </div>
   <div className={s.editorialFaqSupport}>
    <MessageCircle aria-hidden="true"/><span>Still have questions?</span><Link href="/contact">Contact us <ArrowUpRight aria-hidden="true"/></Link>
   </div>
  </div>
 </section>;
}
