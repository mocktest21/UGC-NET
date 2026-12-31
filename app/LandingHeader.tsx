"use client";
import {useEffect,useRef,useState,type CSSProperties} from "react";
import Link from "next/link";
import {ArrowRight,BookOpen,ChevronDown,Check,GraduationCap,Home,Info,LayoutGrid,Mail,HelpCircle} from "lucide-react";
import BrandLogo from "@/components/brand/BrandLogo";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import s from "./landing-header.module.css";

type Exam={id:string;name:string;code:string};
type Paper={id:string;exam_id:string;name:string};
type Subject={id:string;exam_id:string;paper_id:string;name:string};
type Catalog={exams:Exam[];papers:Paper[];subjects:Subject[]};
const empty:Catalog={exams:[],papers:[],subjects:[]};
type Status="idle"|"loading"|"ready"|"error";

export default function LandingHeader(){
 const root=useRef<HTMLElement>(null),nav=useRef<HTMLElement>(null),examTrigger=useRef<HTMLButtonElement>(null),mobileToggle=useRef<HTMLButtonElement>(null),mobileExamTrigger=useRef<HTMLButtonElement>(null);
 const [active,setActive]=useState("home"),[indicator,setIndicator]=useState({left:4,width:64}),[scrolled,setScrolled]=useState(false);
 const [examOpen,setExamOpen]=useState(false),[mobileOpen,setMobileOpen]=useState(false),[mobileExam,setMobileExam]=useState(false);
 const [catalog,setCatalog]=useState<Catalog>(empty),[status,setStatus]=useState<Status>("idle"),[examId,setExamId]=useState(""),[subjectId,setSubjectId]=useState("");
 const request=useRef<AbortController|null>(null);
 const chosen=catalog.exams.find(e=>e.id===examId),papers=catalog.papers.filter(p=>p.exam_id===examId);
 const choices=papers.flatMap(p=>{const children=catalog.subjects.filter(j=>j.paper_id===p.id&&j.exam_id===examId);return children.length?children.map(j=>({id:j.id,name:j.name,paper:p.name})):[{id:p.id,name:p.name,paper:""}]});
 const selected=choices.find(c=>c.id===subjectId);
 async function load(){
  if(request.current)return;
  const controller=new AbortController();request.current=controller;setStatus("loading");
  const timer=window.setTimeout(()=>controller.abort(),10000);
  try{
   const db=createSupabaseBrowserClient();
   const [e,p,j]=await Promise.all([
    db.from("exams").select("id,name,code").eq("is_active",true).eq("engine_ready",true).order("display_order").abortSignal(controller.signal),
    db.from("papers").select("id,exam_id,name").eq("is_active",true).order("display_order").abortSignal(controller.signal),
    db.from("subjects").select("id,exam_id,paper_id,name").eq("is_active",true).order("display_order").abortSignal(controller.signal)
   ]);
   if(e.error||p.error||j.error||controller.signal.aborted)throw Error("Catalog unavailable");
   const exams=(e.data||[]) as Exam[],ids=new Set(exams.map(x=>x.id));
   const papers=((p.data||[]) as Paper[]).filter(x=>ids.has(x.exam_id)),paperIds=new Set(papers.map(x=>x.id));
   const subjects=((j.data||[]) as Subject[]).filter(x=>ids.has(x.exam_id)&&paperIds.has(x.paper_id));
   if(request.current!==controller)return;
   setCatalog({exams,papers,subjects});setExamId(exams[0]?.id||"");setSubjectId("");setStatus("ready");
  }catch{if(request.current===controller)setStatus("error")}
  finally{window.clearTimeout(timer);if(request.current===controller)request.current=null}
 }
 useEffect(()=>()=>{const c=request.current;request.current=null;c?.abort()},[]);
 function openExam(mobile=false){const next=mobile?!mobileExam:!examOpen;if(mobile)setMobileExam(next);else setExamOpen(next);if(next&&(status==="idle"||status==="error"))void load()}
 function closeAll(){setExamOpen(false);setMobileOpen(false);setMobileExam(false)}
 useEffect(()=>{
  const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node)){setExamOpen(false);setMobileOpen(false);setMobileExam(false)}};
  const escape=(e:KeyboardEvent)=>{if(e.key!=="Escape")return;if(mobileExam){setMobileExam(false);mobileExamTrigger.current?.focus()}else if(mobileOpen){setMobileOpen(false);mobileToggle.current?.focus()}else if(examOpen){setExamOpen(false);examTrigger.current?.focus()}};
  document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape)}
 },[examOpen,mobileOpen,mobileExam]);
 useEffect(()=>{
  const mq=window.matchMedia("(max-width: 960px)");const resize=()=>{setExamOpen(false);setMobileOpen(false);setMobileExam(false)};mq.addEventListener("change",resize);return()=>mq.removeEventListener("change",resize)
 },[]);
 useEffect(()=>{
  let raf=0;const sync=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{setScrolled(window.scrollY>20);const cutoff=(root.current?.getBoundingClientRect().bottom||80)+90,features=document.getElementById("features"),exams=document.getElementById("exams");setActive(features&&features.getBoundingClientRect().top<=cutoff?"features":exams&&exams.getBoundingClientRect().top<=cutoff?"exams":"home")})};
  sync();window.addEventListener("scroll",sync,{passive:true});return()=>{window.removeEventListener("scroll",sync);cancelAnimationFrame(raf)}
 },[]);
 const current=examOpen?"exams":active;
 useEffect(()=>{
  const measure=()=>{const el=nav.current?.querySelector<HTMLElement>('[data-nav="'+current+'"]');if(el&&nav.current){const a=el.getBoundingClientRect(),b=nav.current.getBoundingClientRect();if(a.width>0)setIndicator({left:a.left-b.left,width:a.width})}};
  measure();const ro=new ResizeObserver(measure);if(nav.current)ro.observe(nav.current);document.fonts?.ready.then(measure);return()=>ro.disconnect()
 },[current]);
 function goSection(e:React.MouseEvent<HTMLAnchorElement>,id:string){const el=id==="home"?null:document.getElementById(id);if(id!=="home"&&!el)return;e.preventDefault();closeAll();setActive(id);const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;const behavior=reduced?"instant":"smooth";if(el)el.scrollIntoView({behavior});else window.scrollTo({top:0,behavior});window.history.replaceState(null,"",id==="home"?window.location.pathname+window.location.search:"#"+id)}
 function contents(){return <>
   <div className={s.examHeading}>Choose your exam</div>
   {status==="loading"?<p className={s.message} role="status">Loading available exams…</p>:status==="error"?<div className={s.message} role="status">Could not load exams. <button type="button" onClick={()=>void load()}>Try again</button><Link href="/signup" onClick={closeAll}>Continue to signup</Link></div>:status==="ready"&&!catalog.exams.length?<p className={s.message}>No active exams are available yet.</p>:<>
    <div className={s.examList}>{catalog.exams.map(exam=><button type="button" className={s.examCard} key={exam.id} aria-pressed={exam.id===examId} onClick={()=>{setExamId(exam.id);setSubjectId("")}}><span className={s.examIcon}><GraduationCap size={22} aria-hidden="true"/></span><span><strong>{exam.name}</strong><small>{exam.code==="UGC_NET"?"National Eligibility Test":"Explore papers & subjects"}</small></span>{exam.id===examId&&<Check size={17} aria-hidden="true"/>}</button>)}</div>
    {chosen&&<><div className={s.subjectTitle}>Papers & subjects</div><div className={s.subjects}>{choices.map(c=><button type="button" className={s.subject} key={c.id} aria-pressed={selected?.id===c.id} onClick={()=>setSubjectId(c.id)}><BookOpen size={17} aria-hidden="true"/><span><strong>{c.name}</strong>{c.paper&&<small>{c.paper}</small>}</span>{selected?.id===c.id?<Check size={16} aria-hidden="true"/>:<ArrowRight size={15} aria-hidden="true"/>}</button>)}</div></>}
    <Link href="/signup" className={s.examCta} onClick={closeAll}><span><strong>Begin your preparation</strong>{chosen&&<small>{chosen.name}{selected?" · "+selected.name:""}</small>}</span><ArrowRight size={19} aria-hidden="true"/></Link>
   </>}
 </>}
 return <header ref={root} className={s.header} data-scrolled={scrolled} data-mobile-open={mobileOpen}>
  <div className={s.island}>
   <div className={s.top}>
    <Link href="/" className={s.logo} aria-label="Mock Buddy home" onClick={e=>goSection(e,"home")}><BrandLogo size="nav"/></Link>
    <nav ref={nav} className={s.nav} aria-label="Main navigation">
     <span className={s.indicator} aria-hidden="true" style={{"--indicator-left":indicator.left+"px","--indicator-width":indicator.width+"px"} as CSSProperties}/>
     <a href="/" data-nav="home" data-active={current==="home"} aria-current={current==="home"?"page":undefined} onClick={e=>goSection(e,"home")}>Home</a>
     <div className={s.examAnchor} data-open={examOpen}>
      <button ref={examTrigger} data-nav="exams" data-active={current==="exams"} type="button" className={s.examTrigger} aria-expanded={examOpen} aria-controls="mb-header-exam-panel" onClick={()=>openExam()}>Explore exams <ChevronDown size={15} aria-hidden="true"/></button>
      <div className={s.morph} data-open={examOpen} id="mb-header-exam-panel" inert={!examOpen}>
       <div className={s.morphGrid}><div className={s.morphInner}>{contents()}</div></div>
      </div>
     </div>
     <a href="#features" data-nav="features" data-active={current==="features"} onClick={e=>goSection(e,"features")}>Features</a>
     <Link href="/about" data-nav="about" onClick={closeAll}>About us</Link>
    </nav>
    <div className={s.actions}><Link href="/login" className={s.login}>Log in</Link><Link href="/signup" className={s.cta}><span className={s.desktopText}>Get started</span><span className={s.mobileText}>Join free</span><span className={s.ctaArrow}><ArrowRight size={17} aria-hidden="true"/></span></Link><button ref={mobileToggle} type="button" className={s.menuToggle} aria-label={mobileOpen?"Close menu":"Open menu"} aria-expanded={mobileOpen} aria-controls="mb-mobile-header-menu" onClick={()=>{setMobileOpen(v=>!v);if(mobileOpen)setMobileExam(false)}}><span/><span/></button></div>
   </div>
   <div id="mb-mobile-header-menu" className={s.mobileExpansion} data-open={mobileOpen} inert={!mobileOpen}>
    <nav className={s.mobileInner} aria-label="Mobile navigation">
     <a href="/" onClick={e=>goSection(e,"home")}><span className={s.mobileIcon}><Home size={18}/></span>Home<ArrowRight size={15}/></a>
     <button type="button" ref={mobileExamTrigger} aria-expanded={mobileExam} aria-controls="mb-mobile-exam-panel" onClick={()=>openExam(true)}><span className={s.mobileIcon}><GraduationCap size={18}/></span>Explore exams<ChevronDown size={16} className={mobileExam?s.rotated:undefined}/></button>
     <div id="mb-mobile-exam-panel" className={s.mobileExamExpansion} data-open={mobileExam} inert={!mobileExam}><div className={s.mobileExamInner}>{contents()}</div></div>
     <a href="#features" onClick={e=>goSection(e,"features")}><span className={s.mobileIcon}><LayoutGrid size={18}/></span>Features<ArrowRight size={15}/></a>
     <Link href="/about" onClick={closeAll}><span className={s.mobileIcon}><Info size={18}/></span>About us<ArrowRight size={15}/></Link>
     <Link href="/contact" onClick={closeAll}><span className={s.mobileIcon}><Mail size={18}/></span>Contact us<ArrowRight size={15}/></Link>
     <a href="#faq" onClick={e=>goSection(e,"faq")}><span className={s.mobileIcon}><HelpCircle size={18}/></span>FAQs<ArrowRight size={15}/></a>
    </nav>
   </div>
  </div>
 </header>
}
