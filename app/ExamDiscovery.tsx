"use client";
import {useEffect,useState,useRef} from "react";
import Link from "next/link";
import {ArrowLeft,ArrowRight,Pause,Play,GraduationCap,BookOpen,Search} from "lucide-react";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import {roadmap,mergeExams,availabilityLabel,type ExamItem,type LiveExam} from "./exam-roadmap";
import s from "./exam-discovery.module.css";
type Paper={id:string;exam_id:string;name:string};
type Subject={id:string;exam_id:string;paper_id:string;name:string};
function useCatalog(){
 const [exams,setExams]=useState<ExamItem[]>(roadmap),[papers,setPapers]=useState<Paper[]>([]),[subjects,setSubjects]=useState<Subject[]>([]),[live,setLive]=useState<LiveExam[]>([]),[status,setStatus]=useState<"loading"|"ready"|"error">("loading"),[retry,setRetry]=useState(0);
 useEffect(()=>{const c=new AbortController();let active=true;const timer=window.setTimeout(()=>c.abort(),9000);setStatus("loading");(async()=>{try{const db=createSupabaseBrowserClient();const [e,p,j]=await Promise.all([db.from("exams").select("id,code,name").eq("is_active",true).eq("engine_ready",true).order("display_order").abortSignal(c.signal),db.from("papers").select("id,exam_id,name").eq("is_active",true).order("display_order").abortSignal(c.signal),db.from("subjects").select("id,exam_id,paper_id,name").eq("is_active",true).order("display_order").abortSignal(c.signal)]);if(e.error||p.error||j.error||c.signal.aborted)throw Error("Unavailable");if(active){const rows=(e.data||[]) as LiveExam[];setLive(rows);setExams(mergeExams(rows));setPapers((p.data||[]) as Paper[]);setSubjects((j.data||[]) as Subject[]);setStatus("ready")}}catch{if(active){setExams(roadmap);setStatus("error")}}finally{window.clearTimeout(timer)}})();return()=>{active=false;window.clearTimeout(timer);c.abort()}},[retry]);
 return {exams,papers,subjects,live,status,retry:()=>setRetry(n=>n+1)};
}
function Logo({exam}:{exam:ExamItem}){const [failed,setFailed]=useState(false);return <span className={s.logo}>{exam.logo&&!failed?<img src={exam.logo} alt={exam.authority+" logo"} width={72} height={58} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:<GraduationCap size={26} aria-hidden="true"/>}</span>}
function Tile({exam,duplicate=false}:{exam:ExamItem;duplicate?:boolean}){return <Link tabIndex={duplicate?-1:undefined} href={"/exams/"+exam.slug} className={s.tile} data-mb-exam-card data-available={exam.available}><Logo exam={exam}/><strong>{exam.name}</strong><small>{availabilityLabel(exam)}</small></Link>}
function Disclaimer(){return <p className={s.disclaimer}>Independent exam preparation platform. Logos identify examination bodies only; no affiliation or endorsement is implied.</p>}
export function ExamCarousel(){
 const {exams}=useCatalog(),win=useRef<HTMLDivElement>(null),group=useRef<HTMLDivElement>(null),root=useRef<HTMLElement>(null),[paused,setPaused]=useState(false),[reduced,setReduced]=useState(false),[visible,setVisible]=useState(false);
 const hover=useRef(false),focus=useRef(false);
 useEffect(()=>{const m=window.matchMedia("(prefers-reduced-motion: reduce)");const sync=()=>setReduced(m.matches);sync();m.addEventListener("change",sync);return()=>m.removeEventListener("change",sync)},[]);
 useEffect(()=>{const el=root.current;if(!el)return;if(!("IntersectionObserver" in window)){setVisible(true);return}const obs=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{threshold:.05});obs.observe(el);return()=>obs.disconnect()},[]);
 useEffect(()=>{
  if(paused||reduced||!visible)return;
  const el=win.current,first=group.current;if(!el||!first)return;
  let frame=0,last=0,fraction=0;
  const tick=(now:number)=>{
   const elapsed=last?Math.min(now-last,50):0;last=now;
   if(!document.hidden&&!hover.current&&!focus.current){
    const width=first.getBoundingClientRect().width;
    if(width>0&&el.scrollWidth-el.clientWidth>=width-1){
     fraction+=elapsed*.048;
     const step=Math.floor(fraction);fraction-=step;
     if(step>0){const next=el.scrollLeft+step;el.scrollLeft=next>=width?next-width:next}
    }
   }else{fraction=0}
   frame=requestAnimationFrame(tick);
  };
  frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame);
 },[paused,reduced,visible,exams.length]);
 return <section ref={root} className={s.section} id="exams" aria-labelledby="exam-discovery-heading">
 <div className={s.head}><p className={s.kicker}>Find your exam</p><h2 id="exam-discovery-heading">Different exams. One buddy.</h2><p>Start your preparation journey.</p></div>
 <div className={s.window+" "+s.marqueeWindow} ref={win} onPointerEnter={e=>{if(e.pointerType==="mouse")hover.current=true}} onPointerLeave={()=>{hover.current=false}} onPointerDown={e=>{if(e.pointerType!=="mouse")setPaused(true)}} onFocusCapture={()=>{focus.current=true}} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget))focus.current=false}} tabIndex={0} aria-label="Swipe to explore exams"><div className={s.marqueeTrack}><div className={s.marqueeGroup} ref={group}>{exams.map(e=><Tile exam={e} key={e.slug}/>)}</div>{!reduced&&[1,2].map(copy=><div className={s.marqueeGroup} key={copy} aria-hidden="true">{exams.map(e=><Tile exam={e} key={e.slug} duplicate/>)}</div>)}</div></div>
 {!reduced&&<div className={s.controls}><button aria-label={paused?"Resume scrolling":"Pause scrolling"} type="button" onClick={()=>setPaused(p=>!p)}>{paused?<Play size={15}/>:<Pause size={15}/>}</button></div>}
 <div className={s.bottom}><Link className={s.cta} data-mb-arrow href="/exams">Explore all exams <span><ArrowRight size={18}/></span></Link></div>
 </section>
}
export function ExamCatalogue(){
 const {exams,status,retry}=useCatalog(),[query,setQuery]=useState(""),[category,setCategory]=useState("All");
 const categories=["All",...Array.from(new Set(exams.map(e=>e.category)))],results=exams.filter(e=>(category==="All"||category===e.category)&&(e.name+" "+e.description).toLowerCase().includes(query.toLowerCase().trim()));
 return <div className={s.catalog}><div className={s.head}><p className={s.kicker}>Explore exams</p><h1>Find your next milestone.</h1><p>Choose an examination to discover your preparation options.</p></div><label className={s.search}><Search size={20}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search exams" aria-label="Search exams"/></label><div className={s.filters}>{categories.map(c=><button key={c} type="button" aria-pressed={category===c} onClick={()=>setCategory(c)}>{c}</button>)}</div>{status==="error"&&<p className={s.disclaimer}>Availability could not be checked. <button onClick={retry}>Try again</button></p>}<div className={s.catalogGrid}>{results.map(e=><Tile key={e.slug} exam={e}/>)}</div>{!results.length&&<p className={s.disclaimer}>No exams match your search.</p>}<Disclaimer/></div>
}
export function ExamDetails({slug}:{slug:string}){
 const {exams,papers,subjects,live,status,retry}=useCatalog(),exam=exams.find(e=>e.slug===slug),record=live.find(e=>e.code===exam?.code),examPapers=papers.filter(p=>p.exam_id===record?.id);
 if(!exam)return <div className={s.catalog}><Link href="/exams">← All exams</Link><p>{status==="loading"?"Loading examination…":status==="error"?"Exam availability could not be checked.":"Exam not found."}</p>{status==="error"&&<button onClick={retry}>Try again</button>}</div>;
 return <div className={s.catalog}><Link href="/exams" className={s.back}><ArrowLeft size={17}/> All exams</Link><div className={s.detailHero}><Logo exam={exam}/><div><p className={s.kicker}>{availabilityLabel(exam)}</p><h1>{exam.name}</h1><p>{exam.description}</p></div></div>{exam.available?<><Link className={s.cta} href="/signup">Start preparing for free <span><ArrowRight size={18}/></span></Link><h2 className={s.detailHeading}>Explore papers &amp; subjects</h2><div className={s.paperList}>{examPapers.map(p=><div key={p.id} className={s.paper}><BookOpen size={20}/><div><strong>{p.name}</strong>{subjects.filter(j=>j.paper_id===p.id&&j.exam_id===p.exam_id).map(j=><p key={j.id}>{j.name}</p>)}</div></div>)}</div><p className={s.disclaimer}>Practice access depends on published questions and tests. Choose your exam during onboarding.</p></>:<div className={s.pending}><h2>{status==="loading"?"Checking availability…":status==="error"?"Availability not confirmed":"Preparation is coming soon."}</h2><p>{status==="ready"?"Explore our currently available exams while we prepare this examination.":"Check back for the latest exam availability."}</p>{status==="error"&&<button onClick={retry}>Try again</button>}<Link href="/exams" className={s.back}>Explore all exams <ArrowRight size={16}/></Link></div>}<Disclaimer/></div>
}
