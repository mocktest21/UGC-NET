"use client";
import BrandLogo from "@/components/brand/BrandLogo";


import { useEffect, useState } from "react";
import { BarChart3, BookOpen, Bookmark, Check, CheckCircle2, CircleX, Clock3, RotateCcw, SlidersHorizontal, Target, Zap } from "lucide-react";
import v from "./homepage-visuals.module.css";

function MiniScreen({ kind }: { kind: "desktop" | "tablet" | "phone" }) {
  return <div className={`${v.screen} ${v[kind]}`}>
    <div className={v.miniHeader}><BrandLogo size="mini"/><i/></div>
    <div className={v.miniBody}>
      {kind === "desktop" && <div className={v.miniSidebar}><i/><i/><i/><i/></div>}
      <div className={v.miniMain}>
        <b>{kind === "desktop" ? "Practice test" : kind === "tablet" ? "Your notebook" : "Smart Quiz"}</b>
        {kind === "desktop" ? <><div className={v.miniTitle}>Question 01</div><div className={v.miniLines}><i/><i/></div><div className={v.miniOption}><span/>Option A</div><div className={`${v.miniOption} ${v.miniSelected}`}><span/>Option B</div><div className={v.miniOption}><span/>Option C</div><div className={v.miniAction}>Save & next</div></> : kind === "tablet" ? <><div className={v.miniTitle}>Revision</div><div className={v.miniNotebook}><CircleX/> Incorrect</div><div className={v.miniNotebook}><Bookmark/> Saved</div><div className={v.miniNotebook}><CheckCircle2/> Correct</div></> : <><div className={v.miniTitle}>Revisit a question</div><div className={v.miniLines}><i/><i/></div><div className={v.miniOption}><span/>A</div><div className={`${v.miniOption} ${v.miniSelected}`}><span/>B</div><div className={v.miniAction}>Check</div></>}
      </div>
    </div>
  </div>;
}

export function DeviceVisual() {
  return <figure className={v.deviceFigure} role="img" aria-label="Illustrative Mock Buddy previews on laptop, tablet and phone">
    <div className={v.deviceStage} aria-hidden="true">
      <div className={v.orbit}/>
      <div className={v.laptop}><MiniScreen kind="desktop"/><div className={v.laptopBase}/></div>
      <div className={v.tabletFrame}><MiniScreen kind="tablet"/></div>
      <div className={v.phoneFrame}><MiniScreen kind="phone"/></div>
    </div>
  </figure>;
}

export function GrowthVisual() {
  return <figure className={v.growthCard} data-mb-growth>
    <div className={v.growthHeader}><div className={v.growthHeading}><strong>Small steps. Stronger preparation.</strong><span>Make every practice session count.</span></div><div className={v.growthIcon}><Target size={25} aria-hidden="true"/></div></div>
    <svg className={v.growthGraph} viewBox="0 0 520 250" role="img" aria-label="Symbolic upward trend through practice, analysis, revision and refinement; not a forecast of scores">
      <g className={v.growthGrid}><path d="M16 42H504 M16 87H504 M16 132H504 M16 177H504 M16 224H504"/></g>
      <g className={v.growthColumns}>
        <rect className={v.growthColumn} x="30" y="168" width="70" height="56" rx="7"/>
        <rect className={v.growthColumn} x="160" y="129" width="70" height="95" rx="7"/>
        <rect className={v.growthColumn} x="290" y="91" width="70" height="133" rx="7"/>
        <rect className={v.growthColumn} x="420" y="44" width="70" height="180" rx="7"/>
      </g>
      <path className={v.growthTrace} pathLength="1" d="M65 153 C115 153 145 118 195 114 S275 84 325 76 S405 39 455 29 L482 13"/>
      <circle className={v.growthDot} cx="65" cy="153" r="4"/>
      <circle className={v.growthDot} cx="195" cy="114" r="4"/>
      <circle className={v.growthDot} cx="325" cy="76" r="4"/>
      <circle className={v.growthDot} cx="455" cy="29" r="4"/>
      <path className={v.growthArrow} d="M466 13H482L478 28"/>
      <g className={v.growthFinish} transform="translate(491 67)"><circle className={v.growthMilestone} r="14"/><path className={v.growthTick} d="M-6 0 L-2 4 L6 -5"/></g>
    </svg>
    <div className={v.growthLabels} aria-hidden="true"><span>Practise</span><span>Analyse</span><span>Revise</span><span>Refine</span></div>
    <figcaption>Illustrative preparation journey · not actual scores or guaranteed results.</figcaption>
  </figure>;
}

/* Progressive enhancement: content is visible without JavaScript, and only
   elements entering the viewport receive a short, one-time animation. */
export function ScrollReveal() {
  useEffect(()=>{
    if(!("IntersectionObserver" in window)||window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const home=document.getElementById("mock-buddy-home");
    if(!home) return;
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(!entry.isIntersecting) continue;
        const el=entry.target;
        if(el.hasAttribute("data-mb-growth")) el.setAttribute("data-mb-growth-play","true");
        else {
          el.removeAttribute("data-mb-pending");
          if(!el.contains(document.activeElement)) el.setAttribute("data-mb-revealed","true");
        }
        observer.unobserve(el);
      }
    },{threshold:0,rootMargin:"0px 0px 0px 0px"});
    const elements=home.querySelectorAll("[data-mb-reveal], [data-mb-growth]");
    elements.forEach(el=>{
      const rect=el.getBoundingClientRect();
      if(el.hasAttribute("data-mb-growth")) observer.observe(el);
      else if(rect.top>=window.innerHeight){
        el.setAttribute("data-mb-pending","true");
        observer.observe(el);
      } else if(rect.bottom>0) {
        el.setAttribute("data-mb-revealed","true");
      }
    });
    // Keyboard navigation must always make off-screen controls visible.
    function onFocus(event:FocusEvent){
      if(!(event.target instanceof Element)) return;
      let el=event.target.closest("[data-mb-pending]");
      while(el){el.removeAttribute("data-mb-pending");observer.unobserve(el);el=el.parentElement?.closest("[data-mb-pending]")??null;}
    }
    home.addEventListener("focusin",onFocus);
    return ()=>{observer.disconnect();home.removeEventListener("focusin",onFocus);elements.forEach(el=>{el.removeAttribute("data-mb-pending");el.removeAttribute("data-mb-revealed");el.removeAttribute("data-mb-growth-play");});};
  },[]);
  return null;
}

function PreviewFrame({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className={v.frame}>
    <div className={v.frameTop}><div className={v.frameBrand}><BrandLogo compact size="symbol"/><b>{title}</b></div><span className={v.previewLabel}>Interactive example</span></div>
    <div className={v.frameContent}>{children}</div>
  </div>;
}

function BuilderDemo() {
  const [units, setUnits] = useState(["Teaching Aptitude"]);
  const [count, setCount] = useState(25);
  const [minutes, setMinutes] = useState(50);
  const topics = ["Teaching Aptitude", "Research Aptitude", "Communication"];
  return <PreviewFrame title="Build your test">
    <div className={v.field}><span className={v.fieldLabel}>Example paper · UGC NET Paper 1</span><div className={v.choices}>{topics.map(unit=><button type="button" className={units.includes(unit)?v.chosen:v.choice} key={unit} aria-pressed={units.includes(unit)} onClick={()=>setUnits(old=>old.includes(unit)?old.filter(x=>x!==unit):[...old,unit])}>{units.includes(unit)&&<Check size={15} aria-hidden="true"/>}{unit}</button>)}</div></div>
    <div className={v.fieldGrid}><div className={v.field}><span className={v.fieldLabel}>Questions</span><div className={v.choices}>{[10,25,50].map(n=><button type="button" className={count===n?v.chosen:v.choice} key={n} aria-pressed={count===n} onClick={()=>setCount(n)}>{n}</button>)}</div></div><div className={v.field}><span className={v.fieldLabel}>Time limit</span><div className={v.choices}>{[10,25,50].map(n=><button type="button" className={minutes===n?v.chosen:v.choice} key={n} aria-pressed={minutes===n} onClick={()=>setMinutes(n)}>{n} min</button>)}</div></div></div>
    <div className={v.summary} aria-live="polite"><div><b>Your test</b><span>{units.length?units.join(" + "):"All units (no unit filter)"}</span></div><strong>{count} Qs · {minutes} min</strong></div>
    <p className={v.demoFoot}>Try the settings above. This example does not generate a real test or check question availability.</p>
  </PreviewFrame>;
}

const revisionQuestion = "Which measure of central tendency is most affected by extreme values?";
const revisionOptions = ["Median","Arithmetic mean","Mode"];
function RevisionDemo() {
  const [tab,setTab]=useState<"incorrect"|"saved"|"correct">("incorrect");
  const [choice,setChoice]=useState<number|null>(null);
  const [bookmarked,setBookmarked]=useState(true);
  const labels={incorrect:"Incorrect",saved:"Bookmarked",correct:"Correct"};
  return <PreviewFrame title="Notebook → Smart Quiz">
    <div className={v.choices} aria-label="Example notebook filters">{(["incorrect","saved","correct"] as const).map(t=><button type="button" key={t} className={tab===t?v.chosen:v.choice} aria-pressed={tab===t} onClick={()=>{setTab(t);setChoice(null)}}>{labels[t]}</button>)}</div>
    <div className={v.question}>
      <div className={v.questionMeta}>{tab==="correct"?<span className={v.good}><CheckCircle2 size={16}/> Previously correct</span>:tab==="saved"?<span className={v.purple}><Bookmark size={16}/> Bookmarked questions</span>:<span className={v.bad}><CircleX size={16}/> Previous mistake</span>}<button type="button" className={v.iconButton} aria-label={bookmarked?"Remove example bookmark":"Bookmark example question"} aria-pressed={bookmarked} onClick={()=>setBookmarked(x=>!x)}><Bookmark size={19} fill={bookmarked?"currentColor":"none"}/></button></div>
      {tab==="saved"&&!bookmarked?<p className={v.empty}>No saved question in this example. Use the bookmark button to save it again.</p>:<><b>{revisionQuestion}</b><div className={v.optionList}>{revisionOptions.map((option,i)=><button key={option} type="button" className={choice===i?(i===1?v.rightOption:v.wrongOption):v.option} aria-pressed={choice===i} onClick={()=>setChoice(i)}><span>{String.fromCharCode(65+i)}</span>{option}{choice===i&&(i===1?<Check size={18}/>:<CircleX size={18}/>)}</button>)}</div>
      {choice!==null&&<div className={choice===1?v.feedbackGood:v.feedbackBad} role="status"><strong>{choice===1?"Correct!":"Not quite."}</strong> The arithmetic mean uses every value, so unusually high or low observations can shift it.</div>}</>}
    </div>
    <p className={v.demoFoot}>Sample question and feedback only. Your real notebook is built from your own attempts and bookmarks.</p>
  </PreviewFrame>;
}

function AnalyticsDemo() {
  const data=[{name:"Teaching Aptitude",correct:8,total:10},{name:"Research Aptitude",correct:4,total:10},{name:"Communication",correct:6,total:10}];
  const [view,setView]=useState<"accuracy"|"coverage">("accuracy");
  const coverage=[{name:"Teaching Aptitude",seen:12,total:30},{name:"Research Aptitude",seen:10,total:40},{name:"Communication",seen:15,total:30}];
  const rows=view==="accuracy"?data.map(x=>({name:x.name,value:x.correct,total:x.total})):coverage.map(x=>({name:x.name,value:x.seen,total:x.total}));
  return <PreviewFrame title="Understand your preparation">
    <div className={v.choices}><button type="button" className={view==="accuracy"?v.chosen:v.choice} aria-pressed={view==="accuracy"} onClick={()=>setView("accuracy")}>Accuracy</button><button type="button" className={view==="coverage"?v.chosen:v.choice} aria-pressed={view==="coverage"} onClick={()=>setView("coverage")}>Question coverage</button></div>
    <div className={v.chartTitle}><b>{view==="accuracy"?"Unit-wise accuracy":"Available question-bank coverage"}</b><span>Example data</span></div>
    <div className={v.chart}>{rows.map(x=>{const p=Math.round(x.value/x.total*100);return <div className={v.barRow} key={x.name}><div><span>{x.name}</span><b>{x.value}/{x.total} · {p}%</b></div><div className={v.track}><div className={view==="accuracy"&&p<50?v.barAttention:v.bar} style={{width:p+"%"}}/></div></div>})}</div>
    <div className={v.insight}><Target size={20} aria-hidden="true"/><div><b>{view==="accuracy"?"Focus next: Research Aptitude":"Explore unseen questions"}</b><span>{view==="accuracy"?"Lowest accuracy in this example.":"Coverage is based on the available question bank, not syllabus mastery."}</span></div></div>
    <p className={v.demoFoot}>Illustrative numbers, not student results or a predicted exam score.</p>
  </PreviewFrame>;
}

function ExamDemo() {
  const [selected,setSelected]=useState<number|null>(null);
  const [review,setReview]=useState(false);
  return <PreviewFrame title="Exam-style practice">
    <div className={v.examMeta}><span>Question 1 of 4 · sample</span><span><Clock3 size={17}/> Timed mode</span></div>
    <div className={v.examGrid}><div className={v.question}><b>Which of the following is a primary source of data?</b><div className={v.optionList}>{["Published report","Survey responses","Textbook"].map((o,i)=><button type="button" className={selected===i?v.selectedOption:v.option} key={o} aria-pressed={selected===i} onClick={()=>setSelected(i)}><span>{String.fromCharCode(65+i)}</span>{o}</button>)}</div></div><div className={v.palette}><b>Questions</b><div className={v.numbers}>{[1,2,3,4].map(n=><span className={n===1?(review?v.reviewNumber:selected!==null?v.answeredNumber:v.currentNumber):v.number} key={n}>{n}{n===1&&review&&<Bookmark size={11}/>}</span>)}</div><small>{review?"Marked for review":selected!==null?"Answered":"Current question"}</small></div></div>
    <div className={v.choices}><button type="button" className={review?v.chosen:v.choice} aria-pressed={review} onClick={()=>setReview(x=>!x)}><Bookmark size={16}/> {review?"Unmark review":"Mark for review"}</button><button type="button" className={v.choice} onClick={()=>setSelected(null)}><RotateCcw size={15}/> Clear answer</button></div>
    <p className={v.demoFoot}>Try selecting an answer and marking it for review. This is a short interface preview, not a timed or scored test.</p>
  </PreviewFrame>;
}

const showcases=[
  {icon:SlidersHorizontal,kicker:"01 / CUSTOM TEST BUILDER",title:"Your syllabus. Your test. Your pace.",copy:"Why settle for a fixed test when you need to practise just a few topics? Select the paper, choose units, and set the question count and time limit.",points:["Combine the units you want to practise","Choose a quick session or a longer test","Work with questions available in the bank"],demo:BuilderDemo},
  {icon:Zap,kicker:"02 / SMART QUIZ + PERSONAL NOTEBOOK",title:"Don’t let a mistake go to waste.",copy:"Your practice history becomes revision material. Browse correct, incorrect and bookmarked questions in your notebook, then revisit incorrect and saved questions with Smart Quiz.",points:["Find questions you answered incorrectly","Bookmark questions worth revisiting","Build focused revision from previous practice"],demo:RevisionDemo},
  {icon:BarChart3,kicker:"03 / ANALYTICS + QUESTION COVERAGE",title:"Know what to work on next.",copy:"See how you performed across units and topics. Check your question-bank coverage to find untouched questions instead of relying on guesswork.",points:["Compare accuracy across units","See practised and unseen questions","Use results to choose your next practice focus"],demo:AnalyticsDemo},
  {icon:BookOpen,kicker:"04 / EXAM-STYLE MOCKS + LIVE TESTS",title:"Get comfortable with the test environment.",copy:"Practise with an exam-style question interface. Full-length mock tests and scheduled live tests are available when published.",points:["Select answers and mark questions for review","Use the question palette to track your attempt","Practise under time limits in actual tests"],demo:ExamDemo},
];

export function FeatureShowcase() {
  return <div className={v.showcases}>{showcases.map(({icon:Icon,kicker,title,copy,points,demo:Demo},i)=><article className={`${v.showcase} ${i%2===1?v.reverse:""}`} key={kicker}><div className={v.copy} data-mb-reveal><span className={v.kicker}><Icon size={20} aria-hidden="true"/>{kicker}</span><h3>{title}</h3><p>{copy}</p><ul>{points.map(p=><li key={p}><CheckCircle2 size={19} aria-hidden="true"/>{p}</li>)}</ul></div><div data-mb-reveal data-mb-delay="1"><Demo/></div></article>)}</div>;
}
