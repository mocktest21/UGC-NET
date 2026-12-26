"use client";
import PracticeShell from "../PracticeShell";
import Link from "next/link";
import {ArrowLeft} from "lucide-react";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import {Check} from "lucide-react";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import "./build-test.css";

type Row={id:string;name:string;code?:string|null;unit_number?:number|null};
export default function StudentBuildTestPage(){
 const router=useRouter();
 const [supabase]=useState(()=>typeof window==="undefined"?null:createSupabaseBrowserClient());
 const db=supabase!;
 const [loading,setLoading]=useState(true);
 const [examId,setExamId]=useState("");
 const [papers,setPapers]=useState<Row[]>([]);
 const [paperId,setPaperId]=useState("");
 const [preferredSubjectId,setPreferredSubjectId]=useState("");
 const [subjectId,setSubjectId]=useState("");
 const [units,setUnits]=useState<Row[]>([]);
 const [unitCounts,setUnitCounts]=useState<Record<string,number>>({});
 const [unitIds,setUnitIds]=useState<string[]>([]);
 const [count,setCount]=useState(50);
 const [minutes,setMinutes]=useState(50);
 const [available,setAvailable]=useState(0);
 const [subjectReadyForPaper,setSubjectReadyForPaper]=useState("");
 const [unitsLoading,setUnitsLoading]=useState(false);
 const [unitCountsLoading,setUnitCountsLoading]=useState(false);
 const [availableLoading,setAvailableLoading]=useState(false);
 const [error,setError]=useState("");
 const [source,setSource]=useState("all");
 const [busy,setBusy]=useState(false);
 const requestedUnit=useRef("");
 const starting=useRef(false);
 const [subjectName,setSubjectName]=useState("");
 const [availabilityKey,setAvailabilityKey]=useState("");

 useEffect(()=>{
  let live=true;
  const loadBuilder=async()=>{
   if(!supabase){
    if(live){setError("The practice builder could not connect. Please refresh the page.");setLoading(false);}
    return;
   }
   try{
    const {data:authData,error:authError}=await db.auth.getUser();
    if(authError)throw authError;
    if(!authData.user){router.replace("/login");return;}
    const {data:exam,error:examError}=await db.from("exams").select("id").eq("code","UGC_NET").eq("is_active",true).maybeSingle();
    if(examError)throw examError;
    if(!exam){if(live)setError("UGC NET is not available right now. Please try again later.");return;}
    if(live)setExamId(exam.id);
    const [{data:paperRows,error:paperError},{data:preference,error:preferenceError}]=await Promise.all([
     db.from("papers").select("id,name,code").eq("exam_id",exam.id).eq("is_active",true).order("display_order"),
     db.from("student_exam_preferences").select("selected_subject_id").eq("student_id",authData.user.id).eq("exam_id",exam.id).maybeSingle()
    ]);
    if(paperError)throw paperError;
    if(preferenceError)throw preferenceError;
    const params=new URLSearchParams(window.location.search);
    const requestedPaper=params.get("paper");
    requestedUnit.current=params.get("unit")||"";
    if(params.get("source")==="pyq")setSource("pyq");
    const preferred=preference?.selected_subject_id||"";
    const preferredPaperId=(paperRows||[]).find(p=>p.code===requestedPaper)?.id||window.sessionStorage.getItem("mm-practice-paper")||"";
    let preferredSubject: {id:string;paper_id:string}|null=null;
    if(preferred){
     const {data:subject,error:subjectError}=await db.from("subjects").select("id,paper_id").eq("id",preferred).maybeSingle();
     if(subjectError)throw subjectError;
     preferredSubject=subject;
     if(subject&&live){setPreferredSubjectId(subject.id);}
    }
    const allowed=(paperRows||[]) as Row[];
    if(live){
     setPapers(allowed);
     if(preferredSubject&&(!preferredPaperId||preferredPaperId===preferredSubject.paper_id)){
      setPaperId(preferredSubject.paper_id);setSubjectId(preferredSubject.id);
     }else if(preferredPaperId&&allowed.some(p=>p.id===preferredPaperId)){
      setPaperId(preferredPaperId);setSubjectId(preferredSubject?.paper_id===preferredPaperId?preferredSubject.id:"");
     }else if(allowed[0]){
      setPaperId(allowed[0].id);setSubjectId(preferredSubject?.paper_id===allowed[0].id?preferredSubject.id:"");
     }
     window.sessionStorage.removeItem("mm-practice-paper");
    }
   }catch(loadError){
    if(live)setError(loadError instanceof Error?loadError.message:"Unable to load the practice builder. Please try again.");
   }finally{
    if(live)setLoading(false);
   }
  };
  void loadBuilder();
  return()=>{live=false;};
},[router,supabase]);

useEffect(()=>{if(!supabase||!paperId){setSubjectId("");setUnits([]);setUnitIds([]);setSubjectReadyForPaper("");return;}let live=true;setSubjectReadyForPaper("");setSubjectId("");setSubjectName("");setUnits([]);setUnitIds([]);setUnitCounts({});setAvailable(0);void(async()=>{
  const {data,error}=await db.from("subjects").select("id,paper_id,code,name").eq("paper_id",paperId).eq("is_active",true).order("display_order");
  if(!live)return;
  if(error){setError(error.message);setSubjectId("");setSubjectReadyForPaper(paperId);return;}
  const rows=(data||[]) as Array<{id:string;paper_id:string;code?:string|null;name:string}>;
  const preferred=rows.find(s=>s.id===preferredSubjectId);
  const general=rows.find(s=>/general\s*paper|paper\s*1/i.test((s.code||"")+" "+s.name));
  const chosen=papers.find(p=>p.id===paperId)?.code==="PAPER_2"?preferred:(general||(rows.length===1?rows[0]:null));
  setSubjectId(chosen?.id||"");setSubjectName(chosen?.name||"");
  setSubjectReadyForPaper(paperId);
 })();return()=>{live=false;};},[paperId,preferredSubjectId,supabase,papers]);
 useEffect(()=>{if(!supabase||!subjectId){setUnits([]);setUnitIds([]);setUnitsLoading(false);return;}let live=true;setUnitsLoading(true);setUnits([]);setUnitIds([]);void(async()=>{
  const {data,error}=await db.from("units").select("id,name,unit_number").eq("subject_id",subjectId).eq("is_active",true).order("display_order");
  if(!live)return;
  if(error){setError(error.message);setUnits([]);}else {const list=(data||[]) as Row[];setUnits(list);if(requestedUnit.current){const match=list.find(u=>u.id===requestedUnit.current);if(match)setUnitIds([match.id]);requestedUnit.current="";}}
  setUnitsLoading(false);
 })();return()=>{live=false;};},[subjectId,supabase]);



 useEffect(()=>{if(!supabase||!subjectId||!units.length){setUnitCounts({});setUnitCountsLoading(false);return;}let live=true;setUnitCountsLoading(true);setUnitCounts({});void(async()=>{
  const entries=await Promise.all(units.map(async unit=>{let q=db.from("questions").select("id",{count:"exact",head:true}).eq("exam_id",examId).eq("paper_id",paperId).eq("subject_id",subjectId).eq("unit_id",unit.id).eq("status","approved");if(source==="pyq")q=q.eq("source_type","previous_year");if(source==="expected")q=q.eq("source_type","admin_created");const {count}=await q;return [unit.id,count||0] as const;}));
  if(live){setUnitCounts(Object.fromEntries(entries));setUnitCountsLoading(false);}
 })();return()=>{live=false;};},[supabase,examId,paperId,subjectId,units,source]);

 useEffect(()=>{if(!supabase||!examId||!paperId||!subjectId||subjectReadyForPaper!==paperId){setAvailable(0);setAvailableLoading(false);return;}let live=true;setAvailable(0);setAvailableLoading(true);void(async()=>{
  let q=db.from("questions").select("id",{count:"exact",head:true}).eq("exam_id",examId).eq("paper_id",paperId).eq("status","approved");
  if(subjectId)q=q.eq("subject_id",subjectId);
  if(unitIds.length)q=q.in("unit_id",unitIds);
  if(source==="pyq")q=q.eq("source_type","previous_year");
  if(source==="expected")q=q.eq("source_type","admin_created");
  const {count,error}=await q;if(live){setAvailable(error?0:count||0);setAvailableLoading(false);setAvailabilityKey(JSON.stringify([examId,paperId,subjectId,unitIds,source]));if(error)setError(error.message);}
 })();return()=>{live=false;};},[examId,paperId,subjectId,subjectReadyForPaper,unitIds,source,supabase]);

 const selectedPaper=papers.find(p=>p.id===paperId);
 const selectedUnits=units.filter(u=>unitIds.includes(u.id));
 const availabilityReady=availabilityKey===JSON.stringify([examId,paperId,subjectId,unitIds,source])&&!availableLoading;
 const actualCount=availabilityReady?Math.min(count,available,300):0;
 const canStart=!!paperId&&!!subjectId&&subjectReadyForPaper===paperId&&!unitsLoading&&availabilityReady&&available>0&&actualCount>0&&Number.isInteger(minutes)&&minutes>0;
 const summary=useMemo(()=>({paper:selectedPaper?.name||"Select a paper",unit:unitIds.length?selectedUnits.map(u=>u.name).join(", "):"All units"}),[selectedPaper,selectedUnits,unitIds]);
 async function start(){
  if(!canStart||!supabase||starting.current)return;
  starting.current=true;setBusy(true);setError("");
  try{
  const {data,error}=await db.rpc("student_start_practice_test",{
   p_exam_id:examId,p_paper_id:paperId,p_subject_id:subjectId||null,
   p_unit_ids:unitIds,p_question_count:actualCount,
   p_duration_seconds:minutes*60,p_language_code:null,p_source:source
  });
  if(error||!data?.test_id||!data?.attempt_id)throw new Error(error?.message||"Could not prepare your practice test.");
  const result=data as {test_id:string;attempt_id:string;question_count:number};
  const params=new URLSearchParams({test:result.test_id,attempt:result.attempt_id,minutes:String(minutes)});
  router.push("/practice/session?"+params.toString());
  }catch(e){setError(e instanceof Error?e.message:"Could not prepare your practice test.");starting.current=false;setBusy(false);}
 }
 return <PracticeShell>{loading?<MockMasterLoading variant="builder" title="Preparing your test builder" message="Loading your papers and units."/>:<main className="sb-page sb-approved">
  <div className="sb-approved-heading"><Link href="/practice" className="sb-back"><ArrowLeft size={17}/> Practice Centre</Link><h1>Build Your Test</h1></div>
  <div className="sb-layout"><section className="sb-main">
   <div className="sb-fields">
    <section className="sb-field"><label>Select paper</label><div className="sb-choice-grid">{papers.map(p=><button type="button" key={p.id} disabled={busy} className={paperId===p.id?"chosen":""} aria-pressed={paperId===p.id} onClick={()=>{if(p.id===paperId)return;requestedUnit.current="";setPaperId(p.id);setSubjectReadyForPaper("");setUnits([]);setUnitCounts({});setUnitIds([]);setAvailable(0);setError("");}}><b>{p.code==="PAPER_1"?"Paper 1":p.code==="PAPER_2"?"Paper 2":p.name}</b><span className="sb-paper-check" aria-hidden="true">{paperId===p.id?<Check size={14}/>:null}</span></button>)}</div>{subjectName&&<p className="sb-subject">{subjectName}</p>}{subjectReadyForPaper===paperId&&!subjectId&&<p className="sb-warning">Select your subject in <Link href="/profile">your profile</Link>.</p>}</section>
    <section className="sb-field"><div className="sb-label-row"><label>Select units</label><button type="button" className="sb-select-all" disabled={!units.length||unitsLoading||busy} onClick={()=>setUnitIds(unitIds.length===units.length?[]:units.map(u=>u.id))}>{units.length&&unitIds.length===units.length?"Clear all":"Select all"}</button></div><div className="sb-unit-picker"><div className="sb-unit-grid">{unitsLoading?<p>Loading units…</p>:units.map(u=>{const selected=unitIds.includes(u.id);return <button type="button" key={u.id} disabled={busy} className={`sb-unit-card ${selected?"chosen":""}`} aria-pressed={selected} onClick={()=>setUnitIds(old=>old.includes(u.id)?old.filter(id=>id!==u.id):[...old,u.id])}><span className="sb-unit-card-check">{selected?<Check size={14}/>:null}</span><span className="sb-unit-card-copy"><b>{u.name}</b><small>{unitCountsLoading?"Checking bank…":`${(unitCounts[u.id]??0).toLocaleString("en-IN")} questions`}</small></span></button>})}</div></div><p>{unitIds.length?`${selectedUnits.length} selected`:"All units included by default"}</p></section>
    <section className="sb-field"><label htmlFor="sb-source">Question source</label><select id="sb-source" value={source} disabled={busy} onChange={e=>setSource(e.target.value)}><option value="all">All questions</option><option value="pyq">Previous year questions</option><option value="expected">Expected questions</option></select></section>
    <section className="sb-field"><div className="sb-label-row"><label>Number of questions</label><span>{!availabilityReady?"Checking availability…":`${available.toLocaleString("en-IN")} in bank`}</span></div><div className="sb-count-options">{[10,25,50,100].map(n=><button type="button" key={n} disabled={busy} aria-pressed={count===n} className={count===n?"chosen":""} onClick={()=>setCount(n)}>{n}</button>)}<button type="button" className={count===Math.min(300,available)?"chosen":""} onClick={()=>setCount(Math.min(300,available))} disabled={!availabilityReady||!available||busy}>All available (max 300)</button></div>{availabilityReady&&available>0&&count>available&&<p className="sb-warning">Only {available} questions match your filters.</p>}</section>
    <section className="sb-field"><div className="sb-label-row"><label>Duration</label><span>Minutes</span></div><div className="sb-count-options">{[10,25,50,90,120,180].map(n=><button type="button" key={n} disabled={busy} aria-pressed={minutes===n} className={minutes===n?"chosen":""} onClick={()=>setMinutes(n)}>{n} min</button>)}</div><div className="sb-custom-time"><label htmlFor="custom-time">Custom time</label><input id="custom-time" type="number" min="1" max="360" step="1" disabled={busy} value={minutes} onChange={e=>setMinutes(Math.max(1,Math.min(360,Math.floor(Number(e.target.value)||1))))}/><span>minutes</span></div></section>
   </div>
  </section><aside className="sb-side"><div className="sb-summary"><h2>Your test</h2><div><span>Paper</span><b>{selectedPaper?.code==="PAPER_1"?"Paper 1":selectedPaper?.code==="PAPER_2"?"Paper 2":summary.paper}</b></div><div><span>Subject</span><b>{subjectName||"—"}</b></div><div><span>Units</span><b>{unitIds.length?unitIds.length+" selected":"All units"}</b></div><div><span>Source</span><b>{source==="pyq"?"PYQs":source==="expected"?"Expected":"All questions"}</b></div><section className="sb-summary-metrics"><div><strong>{availabilityReady?actualCount:"—"}</strong><small>Questions</small></div><div><strong>{minutes}</strong><small>Minutes</small></div></section><div className="sb-summary-note">{!availabilityReady?"Checking bank availability…":available===0?"No questions match this selection.":"Final set may be smaller if questions are reserved for live tests or unavailable."}</div>{error&&<p className="sb-error" role="alert">{error}</p>}<button type="button" className="sb-start" disabled={!canStart||busy} onClick={()=>void start()}>{busy?"Preparing…":"Start test →"}</button></div></aside></div>
  <div className="sb-mobile-start"><span><b>{availabilityReady?actualCount:"—"} Qs</b> · {minutes} min</span><button type="button" className="sb-start" disabled={!canStart||busy} onClick={()=>void start()}>{busy?"Preparing…":"Start test →"}</button></div>
 </main>}</PracticeShell>;
}
