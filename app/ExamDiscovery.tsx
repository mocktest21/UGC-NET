"use client";
import {useEffect,useState,useRef,useLayoutEffect,type CSSProperties} from "react";
import {createPortal} from "react-dom";
import Link from "next/link";
import {ArrowLeft,ArrowRight,ArrowUpRight,X,GraduationCap,BookOpen,Search} from "lucide-react";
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
const previewInfo:Record<string,{tag:string;structure:string;tint:string;ink:string}>={
 "ugc-net":{tag:"Teaching & research",structure:"Paper 1 & Paper 2",tint:"#eeeaff",ink:"#5142a8"},
 "ssc-chsl":{tag:"Government careers",structure:"Tier 1 & Tier 2",tint:"#e5edff",ink:"#3059a5"},
 "ssc-cgl":{tag:"Government careers",structure:"Tier 1 & Tier 2",tint:"#e5edff",ink:"#3059a5"},
 "ssc-mts":{tag:"Government careers",structure:"Computer-based exam",tint:"#e5edff",ink:"#3059a5"},
 "bank-po":{tag:"Banking careers",structure:"Prelims & Mains",tint:"#e6f4ee",ink:"#22745d"},
 "jee-main":{tag:"Engineering entrance",structure:"Paper 1 / Paper 2",tint:"#fff0dd",ink:"#925914"},
 "neet-ug":{tag:"Medical entrance",structure:"Single written exam",tint:"#fce8ef",ink:"#a13d67"},
 "csir-ugc-net":{tag:"Science & research",structure:"Parts A, B & C",tint:"#e4f3f5",ink:"#21717d"}
};
type QuickPreview={exam:ExamItem;anchor:HTMLElement;activated:boolean;closing?:boolean};
function ExamQuickView({preview,onClose,onEnter,onLeave}:{preview:QuickPreview;onClose:()=>void;onEnter:()=>void;onLeave:()=>void}){
 const panel=useRef<HTMLDivElement>(null);
 const [position,setPosition]=useState<{left:number;top:number}|null>(null);
 const exam=preview.exam,info=previewInfo[exam.slug]||{tag:exam.category,structure:"See exam details",tint:"#eeeaff",ink:"#5142a8"};
 useLayoutEffect(()=>{
  const el=panel.current;if(!el)return;
  const place=()=>{const a=preview.anchor.getBoundingClientRect(),w=window.innerWidth,h=window.innerHeight;
   const narrow=w<=640;const left=narrow?Math.max(12,(w-el.offsetWidth)/2):Math.max(12,Math.min(w-el.offsetWidth-12,a.left+a.width/2-el.offsetWidth/2));
   const height=el.offsetHeight,below=a.bottom+8,above=a.top-height-8;
   const top=narrow?Math.max(12,(h-height)/2):Math.max(12,Math.min(h-height-12,below+height<=h-12?below:above>=12?above:below));
   setPosition({left,top})
  };
  place();const ro=typeof ResizeObserver!=="undefined"?new ResizeObserver(place):null;ro?.observe(el);
  window.addEventListener("resize",place);return()=>{ro?.disconnect();window.removeEventListener("resize",place)}
 },[preview.anchor]);
 useEffect(()=>{if(preview.activated&&!preview.closing&&position)panel.current?.querySelector<HTMLElement>("button")?.focus({preventScroll:true})},[preview,!!position]);
 return createPortal(<div ref={panel} id="mb-exam-quick-view" role="dialog" aria-label={exam.name+" quick view"} className={s.quickView} data-closing={!!preview.closing} inert={!!preview.closing}
 style={{"--quick-tint":info.tint,"--quick-ink":info.ink,left:position?.left??12,top:position?.top??12,visibility:position?"visible":"hidden"} as CSSProperties}
 onPointerEnter={onEnter} onPointerLeave={e=>{if(e.pointerType==="mouse"&&!preview.activated)onLeave()}} onFocusCapture={onEnter}
 onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget)&&!preview.activated)onLeave()}}>
  <div className={s.quickHeader}><Logo key={exam.slug} exam={exam}/><div className={s.quickTitle}><small>{info.tag}</small><h3>{exam.name}</h3></div><button type="button" className={s.quickClose} aria-label="Close exam preview" onClick={onClose}><X size={17}/></button></div>
  <div className={s.quickBody}><p className={s.quickDescription}>{exam.description}.</p><div className={s.quickMeta}><div><small>Exam body</small><strong>{exam.authority}</strong></div><div><small>Exam structure</small><strong>{info.structure}</strong></div></div><Link className={s.quickLink} href={"/exams/"+exam.slug}>Explore {exam.name}<span><ArrowUpRight size={18}/></span></Link></div>
 </div>,document.body)
}
export function ExamCarousel(){
 const {exams}=useCatalog(),win=useRef<HTMLDivElement>(null),group=useRef<HTMLDivElement>(null),root=useRef<HTMLElement>(null),[reduced,setReduced]=useState(false),[visible,setVisible]=useState(false),[preview,setPreview]=useState<QuickPreview|null>(null),[manualPause,setManualPause]=useState(false);
 const hover=useRef(false),focus=useRef(false),touch=useRef(false),openTimer=useRef<number|undefined>(undefined),closeTimer=useRef<number|undefined>(undefined),resumeTimer=useRef<number|undefined>(undefined),exitTimer=useRef<number|undefined>(undefined);
 const clearTimers=()=>{window.clearTimeout(openTimer.current);window.clearTimeout(closeTimer.current)};
 function dismiss(restore=false){clearTimers();window.clearTimeout(exitTimer.current);if(restore&&preview?.activated)preview.anchor.focus({preventScroll:true});if(window.matchMedia("(prefers-reduced-motion: reduce)").matches){setPreview(null);return}setPreview(p=>p?{...p,closing:true}:null);exitTimer.current=window.setTimeout(()=>setPreview(p=>p?.closing?null:p),230)}
 function scheduleClose(){clearTimers();closeTimer.current=window.setTimeout(()=>{if(preview&&!preview.activated&&!preview.closing)dismiss()},220)}
 function show(exam:ExamItem,anchor:HTMLElement,activated=false){clearTimers();window.clearTimeout(exitTimer.current);if(activated){setPreview({exam,anchor,activated:true});return}openTimer.current=window.setTimeout(()=>setPreview(p=>p?.activated&&!p.closing?p:{exam,anchor,activated:false}),220)}
 useEffect(()=>{const m=window.matchMedia("(prefers-reduced-motion: reduce)");const sync=()=>setReduced(m.matches);sync();m.addEventListener("change",sync);return()=>m.removeEventListener("change",sync)},[]);
 useEffect(()=>{const el=root.current;if(!el)return;if(!("IntersectionObserver" in window)){setVisible(true);return}const obs=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{threshold:.05});obs.observe(el);return()=>obs.disconnect()},[]);
 useEffect(()=>()=>{window.clearTimeout(openTimer.current);window.clearTimeout(closeTimer.current);window.clearTimeout(resumeTimer.current);window.clearTimeout(exitTimer.current)},[]);
 useEffect(()=>{
  if(!preview||preview.closing)return;
  const outside=(e:PointerEvent)=>{const target=e.target as Node;if(!preview.anchor.contains(target)&&!document.getElementById("mb-exam-quick-view")?.contains(target)){dismiss()}};
  const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){dismiss(true)}};
  const scroll=(e:Event)=>{if(e.target===document||e.target===window||e.target===win.current){clearTimers();setPreview(null)}};
  document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);window.addEventListener("scroll",scroll,true);
  return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape);window.removeEventListener("scroll",scroll,true)}
 },[preview]);
 useEffect(()=>{
  if(preview||manualPause||reduced||!visible)return;
  const el=win.current,first=group.current;if(!el||!first)return;
  let frame=0,last=0,fraction=0;
  const tick=(now:number)=>{
   const elapsed=last?Math.min(now-last,50):0;last=now;
   if(!document.hidden&&!hover.current&&!focus.current&&!touch.current){
    const width=first.getBoundingClientRect().width;
    if(width>0&&el.scrollWidth-el.clientWidth>=width-1){
     fraction+=elapsed*.048;const step=Math.floor(fraction);fraction-=step;
     if(step>0){const next=el.scrollLeft+step;el.scrollLeft=next>=width?next-width:next}
    }
   }else{fraction=0}
   frame=requestAnimationFrame(tick)
  };
  frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame)
 },[preview,manualPause,reduced,visible,exams.length]);
 function renderTile(exam:ExamItem,duplicate=false){return <button type="button" key={exam.slug} tabIndex={duplicate?-1:0} className={s.tile+" "+s.previewTile} data-mb-exam-card data-available={exam.available} aria-haspopup="dialog" aria-expanded={preview?.exam.slug===exam.slug&&!preview.closing} onPointerEnter={e=>{if(e.pointerType==="mouse")show(exam,e.currentTarget)}} onPointerLeave={e=>{if(e.pointerType==="mouse")scheduleClose()}} onClick={e=>show(exam,e.currentTarget,true)}><Logo exam={exam}/><strong>{exam.name}</strong><small>{availabilityLabel(exam)}</small></button>}
 return <section ref={root} className={s.section} id="exams" aria-labelledby="exam-discovery-heading">
 <div className={s.head}><p className={s.kicker}>Find your exam</p><h2 id="exam-discovery-heading">Different exams. One buddy.</h2><p>Start your preparation journey.</p></div>
 <div className={s.window+" "+s.marqueeWindow} ref={win}
 onPointerEnter={e=>{if(e.pointerType==="mouse")hover.current=true}} onPointerLeave={()=>{hover.current=false;scheduleClose()}}
 onPointerDown={e=>{if(e.pointerType!=="mouse"){window.clearTimeout(resumeTimer.current);touch.current=true}}}
 onPointerUp={()=>{resumeTimer.current=window.setTimeout(()=>{touch.current=false},1800)}} onPointerCancel={()=>{resumeTimer.current=window.setTimeout(()=>{touch.current=false},1800)}}
 onFocusCapture={()=>{focus.current=true}} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget))focus.current=false}}
 onKeyDown={e=>{if(e.target===e.currentTarget&&e.key===" "){e.preventDefault();setManualPause(v=>!v)}}}
 tabIndex={0} aria-label={"Swipe to explore exams. Press Space to "+(manualPause?"resume":"pause")+" automatic scrolling."}>
 <div className={s.marqueeTrack}><div className={s.marqueeGroup} ref={group}>{exams.map(e=>renderTile(e))}</div>{!reduced&&[1,2].map(copy=><div className={s.marqueeGroup} key={copy} aria-hidden="true">{exams.map(e=>renderTile(e,true))}</div>)}</div></div>
 <div className={s.bottom}><Link className={s.cta} data-mb-arrow href="/exams">Explore all exams <span><ArrowRight size={18}/></span></Link></div>
 {preview&&<ExamQuickView preview={preview} onClose={()=>dismiss(true)} onEnter={clearTimers} onLeave={scheduleClose}/>}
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
