"use client";
import MatchingQuestionText from "@/components/ui/MatchingQuestionText";
import {parseInlineStimulusTable} from "@/lib/questions/matching-json";
import CorrectedQuestionPanel,{correctionAssets,type CorrectedQuestion} from "@/components/ui/CorrectedQuestionPanel";
import {useActionToast} from "@/components/ui/ActionToasts";
import {recordFeature} from "@/lib/student/feature-usage";
import {useCallback,useEffect,useMemo,useRef,useState,type CSSProperties} from "react";
import {useRouter} from "next/navigation";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import "./notebook.css";
import {SearchField,MatchText,MobileGlassFilters,useFilterMotion} from "@/components/ui/FilterInteractions";
import StudentWorkspaceHeader from "@/components/navigation/StudentWorkspaceHeader";
import {useBookmarkFeedback} from "@/components/ui/BookmarkFeedback";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import {Bookmark,AlertCircle,RefreshCw,BookOpen,Sparkles,ArrowRight,ArrowLeft,CheckCircle2,XCircle,Search,ChevronRight,ChevronLeft,SlidersHorizontal,NotebookPen,ZoomOut,ZoomIn,Lock,Lightbulb,Check} from "lucide-react";

type Q={corrected_question?:CorrectedQuestion|null;id:string;paper?:string;stage_id?:string;eligible?:boolean;prompt:any;stimulus:any;options:any[];explanation?:any;correctAnswer?:any;subject:string;unit:string;response?:any;testTitle?:string;date?:string;wrongCount?:number;attemptCount?:number;correctCount?:number;incorrectCount?:number};
type Row={id:string;q:Q;right?:Q;wrong?:Q;saved:boolean;latest:"correct"|"incorrect"|"unknown";paper:string;eligible:boolean};
type Tab="all"|"correct"|"incorrect"|"bookmarks";
type RevisionStatus="pending"|"revised"|"mastered";
type Revision={question_id:string;note:string;revision_status:RevisionStatus};
const textOf=(v:any):string=>typeof v==="string"?v:typeof v?.stem?.text==="string"?v.stem.text:typeof v?.text==="string"?v.text:typeof v?.content==="string"?v.content:typeof v?.label==="string"?v.label:"";
const promptText=(p:any)=>textOf(p)||"Question text unavailable";
const correctKey=(key:any)=>key?.correct_option_id??key?.correct_option_ids??key?.correct_answer??key?.answer??key;
const hasValue=(v:any)=>v!==undefined&&v!==null&&v!==""&&(!Array.isArray(v)||v.length>0);
const optionId=(o:any,i:number)=>String(o?.id??o?.value??i);
const optionText=(o:any)=>textOf(o)||String(o?.value??"");
const optionsOf=(q:Q)=>Array.isArray(q.options)?q.options:[];
const answerText=(v:any,options:any[])=>!hasValue(v)?"Not answered":(Array.isArray(v)?v:[v]).map(x=>{const i=options.findIndex((o,j)=>optionId(o,j)===String(x));return i>=0?String.fromCharCode(65+i)+". "+optionText(options[i]):typeof x==="object"?JSON.stringify(x):String(x)}).join(", ");
const matches=(v:any,o:any,i:number)=>hasValue(v)&&(Array.isArray(v)?v:[v]).some(x=>String(x)===optionId(o,i));
const timeOf=(v?:string)=>v&&Number.isFinite(Date.parse(v))?Date.parse(v):0;
const dateOf=(v?:string)=>timeOf(v)?new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Kolkata"}).format(new Date(v!)):"";
const labels:Record<Tab,string>={all:"All",correct:"Correct",incorrect:"Wrong",bookmarks:"Saved"};
const revisionLabels:Record<RevisionStatus,string>={pending:"Pending",revised:"Revised",mastered:"Mastered"};
function NoteEditor({value,onSave,available}:{value?:Revision;onSave:(note:string,status:RevisionStatus)=>Promise<boolean>;available:boolean}){
 const toast=useActionToast();
 const [note,setNote]=useState(value?.note||""),[status,setStatus]=useState<RevisionStatus>(value?.revision_status||"pending"),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const dirty=note!==(value?.note||"")||status!==(value?.revision_status||"pending");
 return <section className="mn-note"><div className="mn-note-head"><h3><NotebookPen size={16}/> Personal note</h3><select aria-label="Revision status" value={status} onChange={e=>{setStatus(e.target.value as RevisionStatus);setMessage("")}} disabled={!available||busy}>{Object.entries(revisionLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div><textarea aria-label="Personal revision note" maxLength={4000} placeholder="Write something worth remembering…" value={note} onChange={e=>{setNote(e.target.value);setMessage("")}} disabled={!available||busy}/><div className="mn-note-actions"><small role="status">{available&&!message&&<Lock size={12} aria-hidden="true"/>}{!available?"Notes temporarily unavailable":message||"Private note"}</small><button type="button" className="mn-btn mn-primary" disabled={!available||busy||!dirty} onClick={async()=>{setBusy(true);setMessage("");const ok=await onSave(note,status);setBusy(false);if(ok)toast({title:"Revision note saved",detail:"Your note and revision status are up to date.",key:"revision-note"});else setMessage("Could not save. Retry.")}}>{busy?"Saving…":<>Save note <Check size={14} aria-hidden="true"/></>}</button></div></section>
}
export default function PersonalNotebookPage(){
 const router=useRouter();
 const [examId,setExamId]=useState(""),[stages,setStages]=useState<{id:string;name:string}[]>([]),[stage,setStage]=useState(""),[candidateStages,setCandidateStages]=useState<{stage_id:string;count:number}[]>([]);
 const [studentId,setStudentId]=useState(""),[bookmarks,setBookmarks]=useState<Q[]>([]),[incorrect,setIncorrect]=useState<Q[]>([]),[correct,setCorrect]=useState<Q[]>([]);
 const bookmarkFeedback=useBookmarkFeedback(studentId&&examId?studentId+":"+examId:"");
 const [meta,setMeta]=useState<Record<string,{paper:string;eligible:boolean}>>({}),[revisions,setRevisions]=useState<Record<string,Revision>>({}),[notesAvailable,setNotesAvailable]=useState(false),[assetUrls,setAssetUrls]=useState<Record<string,string>>({});
 const [tab,setTab]=useState<Tab>("all"),[query,setQuery]=useState(""),[paper,setPaper]=useState(""),[unit,setUnit]=useState(""),[sort,setSort]=useState("recent"),[revisionFilter,setRevisionFilter]=useState(""),[selected,setSelected]=useState(""),[mobileDetail,setMobileDetail]=useState(false);

 const [questionSize,setQuestionSize]=useState(14);
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState(""),[starting,setStarting]=useState(false),[limit,setLimit]=useState(60);
 const detailRef=useRef<HTMLElement>(null),listRef=useRef<HTMLDivElement>(null),drillLock=useRef(false),listScrollY=useRef(0),wasMobileDetail=useRef(false);
 const load=useCallback(async()=>{
  setLoading(true);setError("");setNotice("");setBookmarks([]);setIncorrect([]);setCorrect([]);setMeta({});setRevisions({});setAssetUrls({});setCandidateStages([]);setExamId("");setNotesAvailable(false);
  try{
   const db=createSupabaseBrowserClient(),{data:auth,error:authError}=await db.auth.getUser();
   if(authError)throw Error("Unable to verify your session. Please retry.");
   if(!auth.user){router.replace("/login");return;}
   const uid=auth.user.id;setStudentId(uid);
   const {data,error:rpcError}=await db.rpc("student_get_personal_notebook");if(rpcError)throw Error(rpcError.message);
   const payload=(data||{}) as {exam_id?:string;bookmarks?:Q[];incorrect?:Q[];correct?:Q[];revision_candidates?:{stage_id:string;count:number}[]};
   const {data:workspace,error:workspaceError}=await db.rpc("student_exam_workspace");if(workspaceError||!payload.exam_id||workspace?.primary_exam_id!==payload.exam_id)throw Error("Primary exam changed. Refresh your notebook.");const exam=workspace.exams.find((e:{id:string})=>e.id===payload.exam_id);const stageRows=(exam?.stages||[]) as {id:string;name:string}[];setExamId(payload.exam_id);setStages(stageRows);setStage(old=>stageRows.some(g=>g.id===old)?old:stageRows.length===1?stageRows[0].id:"");setCandidateStages(payload.revision_candidates||[]);
   const saved=payload.bookmarks||[],wrong=payload.incorrect||[],right=payload.correct||[];
   setBookmarks(saved);setIncorrect(wrong);setCorrect(right);
   const qs=[...saved,...wrong,...right],ids=[...new Set(qs.map(q=>q.id))];
   const metadata=Object.fromEntries(qs.map(q=>[q.id,{paper:q.paper||"Paper not tagged",eligible:q.eligible===true}]));setMeta(metadata);
   const notes:Revision[]=[];let notesOk=true;
   for(let i=0;i<ids.length;i+=150){const result=await db.from("student_notebook_revision").select("question_id,note,revision_status").eq("student_id",uid).in("question_id",ids.slice(i,i+150));if(result.error){notesOk=false;break}notes.push(...(result.data||[]) as Revision[]);}
   setNotesAvailable(notesOk);setRevisions(Object.fromEntries(notes.map(r=>[r.question_id,r])));
   setLoading(false);
   const paths=[...new Set(qs.flatMap(q=>[...(q.prompt?.assets||[]),...(q.stimulus?.assets||[]),...(q.explanation?.assets||[]),...optionsOf(q).flatMap(o=>o?.assets||[]),...correctionAssets(q.corrected_question)]).map(a=>a?.storage_path).filter(Boolean).map(String))];
   const signed=await Promise.all(paths.map(async path=>{const {data}=await db.storage.from("Question Image").createSignedUrl(path,3600);return data?.signedUrl?[path,data.signedUrl] as const:null}));
   setAssetUrls(Object.fromEntries(signed.filter((x):x is readonly [string,string]=>x!==null)));
  }catch(e){setError(e instanceof Error?e.message:"Notebook could not be loaded.");setLoading(false);}
 },[router]);
 useEffect(()=>{void load()},[load]);
 useEffect(()=>{const p=new URLSearchParams(window.location.search);if(p.get("category")==="incorrect"){setTab("incorrect");setPaper(p.get("paper")||"");setUnit(p.get("unit")||"");}},[]);
 const rows=useMemo(()=>{
  const map=new Map<string,Row>();
  for(const q of bookmarks)map.set(q.id,{id:q.id,q,saved:true,latest:"unknown",paper:meta[q.id]?.paper||"Paper not tagged",eligible:meta[q.id]?.eligible??false});
  for(const [kind,group] of [["correct",correct],["incorrect",incorrect]] as const)for(const q of group){
   const row=map.get(q.id)||{id:q.id,q,saved:false,latest:"unknown" as const,paper:meta[q.id]?.paper||"Paper not tagged",eligible:meta[q.id]?.eligible??false};
   if(kind==="correct")row.right=q;else row.wrong=q;map.set(q.id,row);
  }
  for(const row of map.values()){
   if(row.right&&row.wrong){const a=timeOf(row.right.date),b=timeOf(row.wrong.date);row.latest=a>b?"correct":b>a?"incorrect":"unknown";row.q=row.latest==="incorrect"?row.wrong:row.right;}
   else if(row.right){row.q=row.right;row.latest="correct";}
   else if(row.wrong){row.q=row.wrong;row.latest="incorrect";}
  }
  return [...map.values()];
 },[bookmarks,correct,incorrect,meta]);
 const papers=useMemo(()=>[...new Set(rows.map(r=>r.paper))].sort(),[rows]);
 const units=useMemo(()=>[...new Set(rows.filter(r=>!paper||r.paper===paper).map(r=>r.q.unit))].filter(Boolean).sort(),[rows,paper]);
 const filtered=useMemo(()=>{
  const term=query.trim().toLowerCase();
  return rows.filter(r=>(tab==="all"||tab==="correct"&&!!r.right||tab==="incorrect"&&!!r.wrong||tab==="bookmarks"&&r.saved)&&(!paper||r.paper===paper)&&(!unit||r.q.unit===unit)&&(!revisionFilter||(revisions[r.id]?.revision_status||"pending")===revisionFilter)&&(!term||[promptText(r.q.prompt),textOf(r.q.stimulus),r.q.unit,r.q.subject,r.paper,revisions[r.id]?.note||""].join(" ").toLowerCase().includes(term))).sort((a,b)=>{
   if(sort==="mistakes")return (b.wrong?.incorrectCount??b.wrong?.wrongCount??0)-(a.wrong?.incorrectCount??a.wrong?.wrongCount??0)||timeOf(b.q.date)-timeOf(a.q.date);
   if(sort==="latest-mistake")return timeOf(b.wrong?.date)-timeOf(a.wrong?.date)||timeOf(b.q.date)-timeOf(a.q.date);
   return Math.max(timeOf(b.right?.date),timeOf(b.wrong?.date))-Math.max(timeOf(a.right?.date),timeOf(a.wrong?.date));
  })
 },[rows,tab,paper,unit,query,sort,revisionFilter,revisions]);
 const resetFilters=()=>{setQuery("");setPaper("");setUnit("");setRevisionFilter("");setSort("recent")};
 const filterControls=<><select aria-label="Paper" value={paper} onChange={e=>{setPaper(e.target.value);setUnit("")}}><option value="">All papers</option>{papers.map(p=><option key={p}>{p}</option>)}</select><select aria-label="Unit" value={unit} onChange={e=>setUnit(e.target.value)}><option value="">All units</option>{units.map(u=><option key={u}>{u}</option>)}</select><select aria-label="Revision status filter" value={revisionFilter} onChange={e=>setRevisionFilter(e.target.value)}><option value="">All revision statuses</option>{Object.entries(revisionLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><select aria-label="Sort questions" value={sort} onChange={e=>setSort(e.target.value)}><option value="recent">Recently answered</option><option value="latest-mistake">Recent mistakes</option><option value="mistakes">Most mistakes</option></select></>;
 useFilterMotion(".mn-list-scroll",JSON.stringify([tab,query,paper,unit,sort,revisionFilter]),!loading&&!error);
 const current=filtered.find(r=>r.id===selected)||filtered[0],index=current?filtered.findIndex(r=>r.id===current.id):-1;
 const currentId=current?.id;
 useEffect(()=>{setLimit(60);setMobileDetail(false)},[tab,query,paper,unit,sort,revisionFilter]);
 // Scroll only after the mobile list/detail switch has committed to the DOM.
 useEffect(()=>{
  if(!window.matchMedia("(max-width:760px)").matches)return;
  if(!mobileDetail||!currentId){
   if(wasMobileDetail.current){
    wasMobileDetail.current=false;
    const frame=requestAnimationFrame(()=>window.scrollTo({top:listScrollY.current,behavior:"instant" as ScrollBehavior}));
    return()=>cancelAnimationFrame(frame);
   }
   return;
  }
  wasMobileDetail.current=true;
  const frame=requestAnimationFrame(()=>{
   const detail=detailRef.current;
   if(!detail)return;
   const header=document.querySelector(".mn-shell .mm-shared-student-header");
   const headerHeight=header?.getBoundingClientRect().height||0;
   window.scrollTo({top:Math.max(0,window.scrollY+detail.getBoundingClientRect().top-headerHeight-8),behavior:"instant" as ScrollBehavior});
  });
  return()=>cancelAnimationFrame(frame);
 },[mobileDetail,currentId]);
 // Keep the floating phone controls just above the actual shared navigation.
 useEffect(()=>{
  if(!mobileDetail||!currentId)return;
  const detail=detailRef.current,nav=document.querySelector("nav.mb-signature-bottom");
  if(!detail||!nav)return;
  const measure=()=>{const height=nav.getBoundingClientRect().height;if(height>0)detail.style.setProperty("--mn-nav-height",`${Math.ceil(height)}px`);else detail.style.removeProperty("--mn-nav-height")};
  measure();const observer=typeof ResizeObserver!=="undefined"?new ResizeObserver(measure):null;observer?.observe(nav);window.addEventListener("resize",measure);
  return()=>{observer?.disconnect();window.removeEventListener("resize",measure);detail.style.removeProperty("--mn-nav-height")};
 },[mobileDetail,currentId]);
 const backToList=()=>{
  if(window.matchMedia("(max-width:760px)").matches){setMobileDetail(false);return;}
  setMobileDetail(false);const item=listRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"]');item?.focus({preventScroll:true});item?.scrollIntoView({block:"nearest"});
 };
 const choose=(r:Row)=>{
  if(window.matchMedia("(max-width:760px)").matches&&!mobileDetail)listScrollY.current=window.scrollY;
  setSelected(r.id);setMobileDetail(true);
 };
 const go=(i:number)=>{
  if(i<0||i>=filtered.length)return;
  setLimit(n=>Math.max(n,i+1));choose(filtered[i]);
  if(window.matchMedia("(min-width:761px)").matches)requestAnimationFrame(()=>listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block:"nearest"}));
 };
 const counts={all:rows.length,correct:correct.length,incorrect:incorrect.length,bookmarks:bookmarks.length};
 const candidates=rows.filter(r=>r.eligible&&(r.saved||!!r.wrong&&!r.right)&&(!stage||r.q.stage_id===stage)).length;
 const toggleBookmark=async(r:Row)=>{
  if(!studentId)return;
  await bookmarkFeedback.run({id:r.id,next:!r.saved,persist:async(saved)=>{
   const db=createSupabaseBrowserClient();const res=saved?await db.from("bookmarks").upsert({student_id:studentId,question_id:r.id},{onConflict:"student_id,question_id",ignoreDuplicates:true}):await db.from("bookmarks").delete().eq("student_id",studentId).eq("question_id",r.id);
   if(res.error)throw res.error;
  },commit:(saved)=>{setBookmarks(old=>saved?[r.q,...old.filter(q=>q.id!==r.id)]:old.filter(q=>q.id!==r.id));if(!saved&&tab==="bookmarks")setMobileDetail(false)}});
 };
 const saveRevision=async(id:string,note:string,status:RevisionStatus)=>{if(!studentId||!notesAvailable)return false;try{const {error}=await createSupabaseBrowserClient().from("student_notebook_revision").upsert({student_id:studentId,question_id:id,note,revision_status:status,updated_at:new Date().toISOString()},{onConflict:"student_id,question_id"});if(error)return false;setRevisions(old=>({...old,[id]:{question_id:id,note,revision_status:status}}));return true;}catch{return false}};
 const start=async()=>{if(drillLock.current||!candidates||!examId||!stage)return;drillLock.current=true;setStarting(true);setError("");try{const {data,error}=await createSupabaseBrowserClient().rpc("student_start_assessment",{p_request:{request_id:crypto.randomUUID(),mode:"smart_quiz",exam_id:examId,stage_id:stage,source:"revision"}});if(error)throw Error(error.message);const r=data as {test_id:string;attempt_id:string;duration_seconds:number};if(!r?.test_id||!r.attempt_id)throw Error("No eligible questions were returned.");void recordFeature("smart_quiz",examId);router.push("/practice/session?"+new URLSearchParams({test:r.test_id,attempt:r.attempt_id,minutes:String(Math.ceil(r.duration_seconds/60))}));}catch(e){setError(e instanceof Error?e.message:"Target Drill could not start.");}finally{setStarting(false);drillLock.current=false}};
 const assets=(v:any)=>Array.isArray(v?.assets)&&v.assets.length>0?<div className="mn-assets">{v.assets.map((a:any,i:number)=>assetUrls[String(a.storage_path)]?<a key={i} href={assetUrls[String(a.storage_path)]} target="_blank" rel="noreferrer"><img src={assetUrls[String(a.storage_path)]} alt={a.alt_text||"Question image"}/></a>:<small key={i}>Image unavailable</small>)}</div>:null;
 const detail=current?(tab==="incorrect"&&current.wrong?current.wrong:tab==="correct"&&current.right?current.right:current.q):null;
 if(loading)return <MockMasterLoading variant="notebook" title="Loading your personal notebook"/>;
 return <main className="mn-shell">{bookmarkFeedback.view}<StudentWorkspaceHeader/><section className={"mn-content mn-redesign"+(mobileDetail&&current?" mn-show-detail":"")}>
  <div className="mn-overview">
   <div className="mn-title-row"><div><h1>Personal Notebook</h1><p>Revise your mistakes and saved questions.</p></div></div>
   <div className="mn-target"><span className="mn-target-icon"><Sparkles size={22}/></span><div><strong>Target Drill</strong><small>{candidates} {candidates===1?"question":"questions"} to revise</small>{stages.length>1&&<select aria-label="Target drill stage" value={stage} disabled={starting} onChange={e=>setStage(e.target.value)}><option value="">Choose stage</option>{stages.map(g=><option key={g.id} value={g.id}>{g.name} ({candidateStages.find(s=>s.stage_id===g.id)?.count||0})</option>)}</select>}</div><button disabled={starting||!candidates||!stage} onClick={()=>void start()}>{starting?"Preparing…":"Start"}<ArrowRight size={16}/></button></div>
   <div className="mn-categories" role="group" aria-label="Question categories">{(["all","correct","incorrect","bookmarks"] as const).map(t=><button type="button" key={t} data-tone={t} aria-pressed={tab===t} title={t==="correct"?"Questions answered correctly in any recorded attempt":t==="incorrect"?"Questions answered incorrectly in any recorded attempt":undefined} onClick={()=>setTab(t)}><small>{labels[t]}</small><strong>{counts[t]}</strong></button>)}</div>
   <div className="mn-toolbar"><SearchField className="mn-search" label="Search notebook" value={query} onChange={setQuery} placeholder="Search notebook"/><div className="mn-filters mb-filter-desktop">{filterControls}{(query||paper||unit||revisionFilter||sort!=="recent")&&<button type="button" className="mn-btn" onClick={resetFilters}>Reset</button>}</div><MobileGlassFilters count={Number(!!paper)+Number(!!unit)+Number(!!revisionFilter)+Number(sort!=="recent")} summary={filtered.length+" matching questions"} onReset={resetFilters}>{filterControls}</MobileGlassFilters></div>
  </div>
  {error&&<p className="mn-error" role="alert">{error} <button className="mn-btn" onClick={()=>void load()}><RefreshCw size={14}/> Retry</button></p>}{notice&&<p className="mn-notice">{notice}</p>}
  <div className="mn-workspace">
   <section className="mn-question-list"><header><div><h2>Questions</h2><small aria-live="polite">{filtered.length} questions{tab!=="all"?" · "+labels[tab]:""}</small></div></header><div ref={listRef} className="mn-list-scroll">{filtered.length===0?<div className="mn-empty"><BookOpen size={24}/><h2>No matching questions</h2><p>Try another category or reset your filters.</p></div>:filtered.slice(0,limit).map((r,i)=><button key={r.id} className="mn-list-item" type="button" aria-current={current?.id===r.id} onClick={()=>choose(r)}><span className="mn-list-top"><span className="mn-result-label" data-tone={r.latest}>{r.latest==="correct"?<CheckCircle2 size={13} aria-hidden="true"/>:r.latest==="incorrect"?<XCircle size={13} aria-hidden="true"/>:null}{r.latest==="correct"?"Last answer correct":r.latest==="incorrect"?"Last answer incorrect":r.right||r.wrong?"Mixed history":"Saved question"}</span><span className="mn-history-tools">{r.wrong&&<span className="mn-mistakes">{r.wrong.incorrectCount??r.wrong.wrongCount??1} {r.latest==="correct"?"wrong earlier":"wrong"}</span>}{r.saved&&<Bookmark size={13} fill="#4f46e5" color="#4f46e5" aria-label="Saved"/>}</span></span><span className="mn-list-question"><strong><MatchText text={promptText(r.q.prompt)} query={query}/></strong><ChevronRight size={15} aria-hidden="true"/></span><span className="mn-list-meta"><span>{r.paper} · {r.q.unit}</span></span>{revisions[r.id]?.revision_status&&revisions[r.id].revision_status!=="pending"&&<small>{revisionLabels[revisions[r.id].revision_status]}</small>}</button>)}{filtered.length>limit&&<button className="mn-btn mn-more" onClick={()=>setLimit(n=>n+60)}>Load more ({filtered.length-limit} remaining)</button>}</div></section>
   {current&&detail?<section className="mn-review mn-review-n411" ref={detailRef} style={{"--mn-question-size":`${questionSize}px`} as CSSProperties}>
    <div className="mn-review-header"><div className="mn-review-header-main"><div className="mn-review-top"><div className="mn-review-title"><button type="button" className="mn-review-tool mn-review-back" aria-label="Back to Notebook questions" title="Back to Notebook" onClick={backToList}><ArrowLeft size={19} aria-hidden="true"/></button><h2>Q. {index+1} <span>/ {filtered.length}</span></h2></div><div className="mn-review-tools"><button type="button" className="mn-review-tool" aria-label="Decrease question text size" title="Zoom out" disabled={questionSize<=12} onClick={()=>setQuestionSize(n=>Math.max(12,n-2))}><ZoomOut size={19} aria-hidden="true"/></button><button type="button" className="mn-review-tool" aria-label="Increase question text size" title="Zoom in" disabled={questionSize>=20} onClick={()=>setQuestionSize(n=>Math.min(20,n+2))}><ZoomIn size={19} aria-hidden="true"/></button><button type="button" className="mn-btn mn-bookmark mn-review-tool" data-mb-bookmark data-mb-pop={bookmarkFeedback.pop===current.id} aria-busy={bookmarkFeedback.pending===current.id} aria-pressed={current.saved} aria-label={current.saved?"Remove saved question":"Save question"} title={current.saved?"Saved question":"Save question"} disabled={!!bookmarkFeedback.pending} onClick={()=>void toggleBookmark(current)}><Bookmark size={19} fill={current.saved?"currentColor":"none"} aria-hidden="true"/></button></div></div><small className="mn-review-unit">{current.paper} · {detail.unit}</small><div className="mn-review-status"><span data-tone={current.latest}>{current.latest==="correct"?<CheckCircle2 size={14} aria-hidden="true"/>:current.latest==="incorrect"?<XCircle size={14} aria-hidden="true"/>:null}{current.latest==="correct"?"Last answer correct":current.latest==="incorrect"?"Last answer incorrect":current.right||current.wrong?"Mixed history":"Not graded here"}</span>{current.wrong&&<span className="mn-mistakes">{current.q.incorrectCount??current.wrong.incorrectCount??current.wrong.wrongCount??1} {current.latest==="correct"?"wrong earlier":"wrong"}</span>}</div></div>{(current.right||current.wrong)&&<div className="mn-review-stats"><span><b>{current.q.attemptCount??"—"}</b> attempts</span><span data-tone="correct"><b>{current.q.correctCount??0}</b> correct</span><span data-tone="incorrect"><b>{current.q.incorrectCount??current.wrong?.wrongCount??0}</b> incorrect</span></div>}</div>
    <div className="mn-review-body">
    {detail.corrected_question&&<CorrectedQuestionPanel correction={detail.corrected_question} renderAssets={a=>assets({assets:a})}/>} {detail.corrected_question&&<p><b>Original attempt version</b> · Historical answer and grading</p>}{textOf(detail.stimulus)&&!parseInlineStimulusTable(promptText(detail.prompt),textOf(detail.stimulus),detail.prompt?.studio_format)&&<div className="mn-passage"><MatchingQuestionText text={textOf(detail.stimulus)} format={detail.prompt?.studio_format}/></div>}{assets(detail.stimulus)}<div className="mn-stem"><MatchingQuestionText text={promptText(detail.prompt)} stimulusText={textOf(detail.stimulus)} format={detail.prompt?.studio_format}/></div>{assets(detail.prompt)}
    <div className="mn-review-options">{optionsOf(detail).map((o,i)=>{const id=optionId(o,i),key=matches(correctKey(detail.correctAnswer),o,i),old=matches(detail.response,o,i),state=key?"correct":old&&hasValue(correctKey(detail.correctAnswer))?"incorrect":"neutral";return <div key={id+"-"+i} className="mn-review-option" data-tone={state}><div className="mn-option-button"><span>{String.fromCharCode(65+i)}</span><b>{optionText(o)}</b>{key?<CheckCircle2 size={18} aria-label="Correct option"/>:old&&state==="incorrect"?<XCircle size={18} aria-label="Previous incorrect answer"/>:null}</div>{assets(o)}</div>})}</div>
    <div className="mn-answer-pair">{hasValue(detail.response)&&<div data-tone={tab==="incorrect"?"incorrect":tab==="correct"?"correct":current.latest}><small>{tab==="incorrect"?"Previous incorrect answer":tab==="correct"?"Previous correct answer":"Last graded answer"}{dateOf(detail.date)?" · "+dateOf(detail.date):""}</small><strong>{answerText(detail.response,optionsOf(detail))}</strong></div>}<div className="mn-answer-key"><small>Correct answer (saved question version)</small><strong>{hasValue(correctKey(detail.correctAnswer))?answerText(correctKey(detail.correctAnswer),optionsOf(detail)):"Answer unavailable"}</strong></div></div>{(textOf(detail.explanation)||detail.explanation?.assets?.length>0)&&<div className="mn-explain"><h3><Lightbulb size={17} aria-hidden="true"/> Explanation</h3><MatchingQuestionText text={textOf(detail.explanation)}/>{assets(detail.explanation)}</div>}</div>
    <NoteEditor key={current.id} value={revisions[current.id]} available={notesAvailable} onSave={(note,status)=>saveRevision(current.id,note,status)}/>
    <div className="mn-review-nav" role="group" aria-label="Question navigation"><button type="button" className="mn-btn mn-review-prev" aria-label="Previous question" title="Previous question" disabled={index<=0} onClick={()=>go(index-1)}><ChevronLeft size={19} aria-hidden="true"/></button><div className="mn-review-progress"><strong aria-live="polite">{String(index+1).padStart(2,"0")} / {filtered.length}</strong><span className="mn-review-progress-track" role="progressbar" aria-label="Question position" aria-valuemin={0} aria-valuemax={filtered.length} aria-valuenow={index+1}><span style={{width:`${(index+1)/filtered.length*100}%`}}/></span></div><button type="button" className="mn-btn mn-primary" disabled={index>=filtered.length-1} onClick={()=>go(index+1)}>Next <ArrowRight size={16} aria-hidden="true"/></button></div>
   </section>:<section className="mn-review mn-no-review"><BookOpen size={32}/><h2>Select a question to revise</h2></section>}
  </div>
 </section><footer className="mn-footer">© {new Date().getFullYear()} Mock Buddy <span>Practice. Improve. Achieve.</span></footer></main>
}
