"use client";
import BrandLogo from "@/components/brand/BrandLogo";


import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BarChart3, Bookmark, Check, CheckCircle2, CircleX, Clock3, Pause, Play, RotateCcw, SlidersHorizontal, Target } from "lucide-react";
import j from "./preparation-journey.module.css";

const steps = [
  { icon: SlidersHorizontal, title: "Practise your way", description: "Choose what to study and how much time to spend.", label: "Build a custom test", detail: "Pick a few units and set a question count and duration." },
  { icon: BarChart3, title: "Understand your results", description: "See performance across units and topics after practice.", label: "Review your results", detail: "Compare accuracy to see which unit needs more attention." },
  { icon: Bookmark, title: "Learn from mistakes", description: "Revisit incorrect answers and questions you saved.", label: "Revisit your mistakes", detail: "Open your notebook to review a question you previously got wrong." },
  { icon: Target, title: "Practise with purpose", description: "Use focused revision to work on areas that need attention.", label: "Start focused revision", detail: "Use Smart Quiz to practise previously incorrect questions, then repeat the cycle." },
];
const STEP_MS = 6000;
const exampleResults = [
  { unit: "Teaching Aptitude", correct: 3, total: 4 },
  { unit: "Research Aptitude", correct: 1, total: 4 },
  { unit: "Communication", correct: 2, total: 2 },
];

function Scene({ step }: { step: number }) {
  if (step === 0) return <div className={j.scene}>
    <div className={j.smallLabel}>Example units</div>
    <div className={j.unitList}>{exampleResults.map(({unit},i)=><div key={unit} className={j.selectedUnit} style={{animationDelay:(i*110)+"ms"}}><Check size={17} aria-hidden="true"/>{unit}</div>)}</div>
    <div className={j.metrics}><div><span>Questions</span><strong>10</strong></div><div><span><Clock3 size={15} aria-hidden="true"/> Time limit</span><strong>20 min</strong></div></div>
    <div className={j.callout}><SlidersHorizontal size={21} aria-hidden="true"/><div><b>One test, your choices.</b><span>Choose the units and session length that suit you.</span></div></div>
  </div>;
  if (step === 1) return <div className={j.scene}>
    <div className={j.resultHead}><div><span className={j.smallLabel}>Example accuracy</span><strong>60%</strong></div><span>6 of 10 correct</span></div>
    <div className={j.bars}>{exampleResults.map(({unit,correct,total},i)=><div key={unit} className={j.barRow}><div><span>{unit}</span><b>{correct}/{total} · {Math.round(correct/total*100)}%</b></div><div className={j.track}><div className={unit==="Research Aptitude"?j.attentionBar:j.bar} style={{width:(correct/total*100)+"%",animationDelay:(i*120)+"ms"}}/></div></div>)}</div>
    <div className={j.callout}><Target size={21} aria-hidden="true"/><div><b>Focus on Research Aptitude.</b><span>It has the lowest accuracy in this example.</span></div></div>
  </div>;
  if (step === 2) return <div className={j.scene}>
    <div className={j.smallLabel}>Notebook · incorrect questions</div>
    <div className={j.question}><div className={j.mistake}><CircleX size={16} aria-hidden="true"/> Previous mistake <Bookmark size={16} aria-hidden="true"/></div><b>Which is a primary source of data?</b><div className={j.wrong}><CircleX size={17} aria-hidden="true"/> Published report <small>Previous answer</small></div><div className={j.right}><CheckCircle2 size={17} aria-hidden="true"/> Survey responses <small>Correct answer</small></div><p>Primary data is collected directly for the research.</p></div>
    <div className={j.callout}><Bookmark size={21} aria-hidden="true"/><div><b>Make your practice history useful.</b><span>Revisit questions you got wrong or bookmarked.</span></div></div>
  </div>;
  return <div className={j.scene}>
    <div className={j.smallLabel}>Smart Quiz · example revision</div>
    <div className={j.revision}><div className={j.revisionIcon}><Target size={27} aria-hidden="true"/></div><div><b>Previously incorrect questions</b><span>4 questions from the example test</span></div></div>
    <div className={j.unitList}><div className={j.selectedUnit}><Check size={17} aria-hidden="true"/> Teaching Aptitude · 1 question</div><div className={j.selectedUnit}><Check size={17} aria-hidden="true"/> Research Aptitude · 3 questions</div></div>
    <div className={j.callout}><RotateCcw size={21} aria-hidden="true"/><div><b>Practise again. Review again.</b><span>Use your next attempt to guide your preparation.</span></div></div>
  </div>;
}

export default function PreparationJourney() {
  const root = useRef<HTMLDivElement>(null);
  const [active,setActive] = useState(0);
  const [playing,setPlaying] = useState(false);
  const [visible,setVisible] = useState(false);
  const [pageVisible,setPageVisible] = useState(true);
  const [reduced,setReduced] = useState(false);
  const started = useRef(false);
  const userControlled = useRef(false);
  useEffect(()=>{
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { setReduced(media.matches); if(media.matches) setPlaying(false); };
    sync();
    media.addEventListener("change",sync);
    const onVisibility = () => setPageVisible(!document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange",onVisibility);
    const observer = new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{threshold:0.2});
    if(root.current) observer.observe(root.current);
    return ()=>{media.removeEventListener("change",sync);document.removeEventListener("visibilitychange",onVisibility);observer.disconnect();};
  },[]);
  useEffect(()=>{
    if(visible&&!reduced&&!started.current&&!userControlled.current&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches){
      started.current=true;
      setPlaying(true);
    }
  },[visible,reduced]);
  useEffect(()=>{
    if(!playing||!visible||!pageVisible) return;
    const timer=window.setTimeout(()=>{
      if(active===steps.length-1) setPlaying(false);
      else setActive(active+1);
    },STEP_MS);
    return ()=>window.clearTimeout(timer);
  },[active,playing,visible,pageVisible]);
  function select(index:number){
    userControlled.current=true;
    setPlaying(false);
    setActive(index);
  }
  function toggle(){
    userControlled.current=true;
    if(playing){setPlaying(false);return;}
    if(active===steps.length-1) setActive(0);
    setPlaying(true);
  }
  const current=steps[active];
  const running=playing&&visible&&pageVisible;
  return <div className={j.journey} ref={root} aria-label="Interactive Mock Buddy preparation walkthrough">
    <div className={j.stepList} role="group" aria-label="Choose a preparation step">
      {steps.map(({icon:Icon,title,description},i)=><button type="button" key={title} data-mb-reveal data-mb-delay={i} onClick={()=>select(i)} className={active===i?j.activeStep:j.step} aria-pressed={active===i}><div className={j.stepIcon}><Icon size={23} aria-hidden="true"/></div><div className={j.stepText}><span>STEP 0{i+1}</span><strong>{title}</strong><small>{description}</small></div>{active===i&&<ArrowRight className={j.stepArrow} size={18} aria-hidden="true"/>}</button>)}
    </div>
    <div className={j.preview} data-mb-reveal data-mb-delay="1">
      <div className={j.previewTop}><div className={j.brand}><BrandLogo compact size="symbol"/><b>Preparation walkthrough</b></div><span className={j.demoTag}>Illustrative example</span></div>
      <div className={j.progress} aria-hidden="true">{steps.map((_,i)=><div className={j.segment} key={i}><div key={i===active?String(active)+String(running):String(i)} className={i<active?j.complete:i===active?running?j.filling:j.current:j.future}/></div>)}</div>
      <div className={j.stage} aria-live={playing?"off":"polite"} aria-atomic="true">
        <div key={active} className={j.stageInner}><div className={j.stageTitle}><span className={j.smallLabel}>STEP {active+1} OF {steps.length}</span><h3>{current.label}</h3><p>{current.detail}</p></div><Scene step={active}/></div>
      </div>
      <div className={j.controls}><button type="button" className={j.play} onClick={toggle}>{playing?<Pause size={17} aria-hidden="true"/>:active===steps.length-1?<RotateCcw size={17} aria-hidden="true"/>:<Play size={17} aria-hidden="true"/>}{playing?"Pause":active===steps.length-1?"Replay":"Play walkthrough"}</button><span className={j.count}>{active+1} / {steps.length}</span><div className={j.arrows}><button type="button" aria-label="Previous step" disabled={active===0} onClick={()=>select(active-1)}><ArrowLeft size={19} aria-hidden="true"/></button><button type="button" aria-label={active===steps.length-1?"Return to first step":"Next step"} onClick={()=>select((active+1)%steps.length)}>{active===steps.length-1?<RotateCcw size={19} aria-hidden="true"/>:<ArrowRight size={19} aria-hidden="true"/>}</button></div></div>
      <p className={j.note}>Example questions and results only. No real test attempt or student data is used.</p>
    </div>
  </div>;
}
