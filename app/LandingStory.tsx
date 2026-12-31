import Link from "next/link";
import BrandLogo from "@/components/brand/BrandLogo";
import { ArrowRight, Check, SlidersHorizontal, Monitor, BookOpen, BarChart3, RotateCcw, Users, Flag } from "lucide-react";
import s from "./landing-story.module.css";

const chapters=[
 {step:"Practise",title:"Start with a purpose.",feature:"Smart Quiz & Build Your Test",description:"Choose your units, questions and time.",Icon:SlidersHorizontal},
 {step:"Attempt",title:"Feel exam-ready.",feature:"Exam Window, Mock Tests & PYQs",description:"Practise original papers in a timed exam environment.",Icon:Monitor},
 {step:"Learn",title:"Make mistakes useful.",feature:"Results & Detailed Solutions",description:"Understand why an answer went wrong.",Icon:BookOpen},
 {step:"Analyse",title:"Know where you stand.",feature:"Performance & Time Analysis",description:"Spot weak units and improve time management.",Icon:BarChart3},
 {step:"Improve",title:"Come back stronger.",feature:"Smart Quiz & Focused Revision",description:"Revisit mistakes. Focus your next attempt.",Icon:RotateCcw},
 {step:"Guidance",title:"Don't prepare alone.",feature:"Personal Mentorship",description:"Discuss doubts and strategy with available mentors.",Icon:Users},
 {step:"Progress",title:"Every attempt counts.",feature:"Your Preparation Progress",description:"Track your practice and stay consistent.",Icon:Flag}
];
function Line({label,value}:{label:string;value:string}){return <div className={s.line}><span>{label}</span><strong>{value}</strong></div>}
function Action({children}:{children:string}){return <div className={s.action}>{children}</div>}
function Stats({items}:{items:[string,string][]}){return <div className={s.stats}>{items.map(([label,value])=><div className={s.stat} key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>}
function Accuracy(){return <div className={s.panel}><b>Unit-wise accuracy</b>{[["Teaching aptitude",80],["Research aptitude",45],["Communication",70]].map(([label,value])=><div key={label}><Line label={String(label)} value={value+"%"}/><div className={s.bar}><span style={{width:value+"%"}}/></div></div>)}</div>}
function Screen({chapter,mobile=false}:{chapter:number;mobile?:boolean}){
 let content;
 if(chapter===0)content=mobile?<><h4>Smart Quiz</h4><p>Focus on your next practice</p><div className={s.panel}><Line label="Previous mistakes" value="›"/><Line label="Teaching aptitude" value="›"/><Line label="Research aptitude" value="›"/></div><Action>Start practice</Action></>:<><h4>Build Your Test</h4><p>UGC NET · Paper 1</p><div className={s.panels}><div className={s.panel}><b>Choose units</b><Line label="Teaching aptitude" value="✓"/><Line label="Research aptitude" value="✓"/><Line label="Communication" value="○"/></div><div className={s.panel}><b>Test settings</b><Line label="Questions" value="20"/><Line label="Duration" value="20 min"/><Action>Create test</Action></div></div></>;
 else if(chapter===1){const question=<div className={s.panel}><b>Question 08</b><p>Which of the following supports active learning?</p><Line label="A. Rote learning" value="○"/><Line label="B. Discussion" value="✓"/><Line label="C. One-way lecture" value="○"/><Line label="D. Limited feedback" value="○"/><Action>Save & Next</Action></div>;content=<><h4>Mock Test</h4><p>UGC NET · Time remaining 29:48</p>{mobile?question:<div className={s.panels}>{question}<div className={s.panel}><b>Question palette</b><div className={s.questionGrid}>{Array.from({length:20},(_,i)=><span key={i} data-state={i===7?"current":i<7?"done":"new"}>{i+1}</span>)}</div><Line label="Mark for review" value="☆"/></div></div>}</>}
 else if(chapter===2)content=mobile?<><h4>Review solution</h4><div className={s.panel}><b>Question 08</b><Line label="Your answer" value="A"/><Line label="Correct answer" value="B"/><p>Active learning involves discussion and applying concepts.</p></div><Action>Next solution</Action></>:<><h4>Test Result</h4><Stats items={[["Correct","14"],["Incorrect","6"],["Accuracy","70%"]]}/><div className={s.panel}><b>Question-wise review</b><Line label="Question 01" value="Correct"/><Line label="Question 08" value="Review solution"/><Line label="Question 09" value="Correct"/></div></>;
 else if(chapter===3)content=mobile?<><h4>Time Analysis</h4><Stats items={[["Average time","42s"],["Correct","35s"]]}/><div className={s.panel}><b>Most time-consuming</b><Line label="Question 08" value="82s"/><Line label="Question 14" value="67s"/><Line label="Question 19" value="61s"/></div></>:<><h4>Performance Analysis</h4><Stats items={[["Accuracy","70%"],["Attempted","20"],["Average time","42s"]]}/><Accuracy/></>;
 else if(chapter===4)content=mobile?<><h4>Smart Quiz</h4><p>Revisit previous mistakes</p><div className={s.panel}><Line label="Question 02" value="○"/><Line label="Question 08" value="○"/><Line label="Question 14" value="○"/></div><Action>Start focused practice</Action></>:<><h4>Revise & Improve</h4><Stats items={[["Incorrect","6"],["Bookmarked","3"],["Attempted","20"]]}/><div className={s.panel}><b>Focus your next attempt</b><Line label="Research aptitude" value="Practise"/><Line label="Previous incorrect questions" value="Revisit"/></div><Action>Start Smart Quiz</Action></>;
 else if(chapter===5)content=mobile?<><h4>Book a session</h4><div className={s.panel}><b>Session type</b><Line label="Doubt discussion" value="○"/><Line label="Strategy & planning" value="✓"/><Line label="Syllabus guidance" value="○"/></div><Action>Choose session</Action></>:<><h4>Explore Mentors</h4><p>Illustrative session options · subject to availability</p><div className={s.panels}><div className={s.panel}><b>Subject guidance</b><p>Discuss concepts and doubts with an available mentor.</p><Action>View mentors</Action></div><div className={s.panel}><b>Preparation strategy</b><p>Discuss your goals and study plan.</p><Action>Explore sessions</Action></div></div></>;
 else content=mobile?<><h4>Your Progress</h4><div className={s.panel}><b>Today's goal</b><Line label="Practised" value="20"/><Line label="Remaining" value="10"/><div className={s.bar}><span style={{width:"67%"}}/></div></div><Action>Keep practising</Action></>:<><h4>Your Progress</h4><Stats items={[["Practised","20"],["Accuracy","70%"],["Today's goal","30"]]}/><div className={s.panel}><b>Your preparation</b><Line label="Practised questions" value="✓"/><Line label="Reviewed mistakes" value="✓"/><Line label="Next focused practice" value="›"/></div></>;
 return <><div className={s.screenNav}><div className={s.brand}><BrandLogo size="mini"/></div><small>Illustrative preview</small></div><div className={s.screenBody}>{content}</div></>
}
function ChapterVisual({chapter}:{chapter:number}){
 const kind=chapter===1?"exam":chapter===4?"phone":chapter===2?"solution":chapter===5?"mentor":chapter===6?"progress":"laptop";
 const laptop=<div className={s.laptop}><div className={s.laptopFrame}><Screen chapter={chapter}/></div><div className={s.base}/></div>;
 const phone=<div className={s.phone}><div className={s.notch}/><Screen chapter={chapter} mobile/></div>;
 return <div className={s.visual} data-kind={kind} data-mb-tilt aria-hidden="true">
 {kind==="laptop"?laptop:kind==="exam"?<>{laptop}{phone}</>:kind==="phone"?phone:kind==="solution"?
 <div className={s.floating}><Screen chapter={chapter} mobile/></div>:kind==="mentor"?
 <div className={s.mentorVisual}><div className={s.mentorCard}><span className={s.mentorIcon}><Users/></span><strong>Find a mentor</strong><small>Subject guidance &amp; preparation strategy</small><span className={s.mentorAction}>Explore mentors →</span></div><div className={s.mentorCard}><span className={s.mentorIcon}><BookOpen/></span><strong>Your session</strong><small>Discuss doubts &amp; plan your next steps</small><span className={s.mentorAction}>Choose a session →</span></div></div>:
 <div className={s.progressVisual}><div className={s.goalRing}><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" stroke="#eae8fc"/><circle cx="50" cy="50" r="42" pathLength="100" className={s.goalFill}/></svg><div className={s.goalValue}>20<small>of 30 questions</small></div></div><div className={s.goalCopy}><strong>Today's goal</strong><small>One step closer to your target.</small><span><Check/> Keep the momentum</span></div></div>}
 </div>
}
export default function LandingStory(){
 return <section className={s.story} id="features" aria-labelledby="mb-story-heading"><div className={s.wrap}>
 <div className={s.intro} data-reveal><span className={s.kicker}>Your preparation journey with Mock Buddy</span><h2 id="mb-story-heading">Every attempt. <em>A better version of you.</em></h2><p>From your first practice to your next breakthrough.</p></div>
 <div className={s.timeline}>{chapters.map(({step,title,feature,description,Icon},i)=><article className={s.chapter} key={step}>
 <span className={s.number} aria-hidden="true">{String(i+1).padStart(2,"0")}</span>
 <div className={s.copy} data-reveal><span className={s.chapterTag}><Icon aria-hidden="true"/>{step}</span><h3>{title}</h3><span className={s.featureName}>{feature}</span><p>{description}</p></div>
 <div data-reveal data-delay="1"><ChapterVisual chapter={i}/></div>
 </article>)}</div>
 <p className={s.caption}>Illustrative previews · Actual screens and availability may vary.</p>
 <div className={s.cta} data-reveal><div><h3>Ready to begin your journey?</h3><p>Practise, analyse, improve and prepare with Mock Buddy.</p></div><Link href="/signup">Start your journey for free <ArrowRight size={18} aria-hidden="true"/></Link></div>
 </div></section>
}
