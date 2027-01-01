"use client";
import {FormSpinner} from "@/components/ui/SmartFormFeedback";
import {recordFeature} from "@/lib/student/feature-usage";
import PracticeShell from "../PracticeShell";
import Link from "next/link";
import {ArrowLeft,ArrowRight,Check,ChevronDown,Layers,Minus,Plus} from "lucide-react";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {readPrimaryPracticeContext,paperLabel,type WorkspacePaper} from "@/lib/student/exam-workspace";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import "./build-test.css";
import {useExpandMotion} from "@/components/ui/useExpandMotion";
import {useFilterMotion} from "@/components/ui/FilterInteractions";

type Row={id:string;name:string;code?:string|null;unit_number?:number|null};
export default function StudentBuildTestPage(){
 const router=useRouter();
 const [supabase]=useState(()=>typeof window==="undefined"?null:createSupabaseBrowserClient());
 const db=supabase!;
 const [loading,setLoading]=useState(true);
 const [examId,setExamId]=useState(""),[examName,setExamName]=useState("");
 const [paperOptions,setPaperOptions]=useState<WorkspacePaper[]>([]),[subjectOptions,setSubjectOptions]=useState<{id:string;name:string}[]>([]);
 const [papers,setPapers]=useState<Row[]>([]);
 const [paperId,setPaperId]=useState("");
 const [preferredSubjectId,setPreferredSubjectId]=useState("");
 const [subjectId,setSubjectId]=useState("");
 const [units,setUnits]=useState<Row[]>([]);
 const [unitCounts,setUnitCounts]=useState<Record<string,number|null>>({});
 const [unitIds,setUnitIds]=useState<string[]>([]);
 const [count,setCount]=useState(50);
 const [manualTime,setManualTime]=useState<string|null>(null);
 const [allAvailable,setAllAvailable]=useState(false);
 const [unitsOpen,setUnitsOpen]=useState(false);
 const captureUnits=useExpandMotion(".sbv2-units",unitsOpen,700);
 const [paper2Name,setPaper2Name]=useState("");
 const [unitsReadyFor,setUnitsReadyFor]=useState("");
 const [available,setAvailable]=useState(0);
 const [subjectReadyForPaper,setSubjectReadyForPaper]=useState("");
 const [unitsLoading,setUnitsLoading]=useState(false);
 const [unitCountsLoading,setUnitCountsLoading]=useState(false);
 const [availableLoading,setAvailableLoading]=useState(false);
 const [error,setError]=useState("");
 const [source,setSource]=useState("all"),[year,setYear]=useState(""),[years,setYears]=useState<number[]>([]);const request=useRef<{key:string;id:string}|null>(null);
 const [busy,setBusy]=useState(false);
 const requestedUnit=useRef("");const requestedSubject=useRef("");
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
    const exam=await readPrimaryPracticeContext(db);
    const params=new URLSearchParams(window.location.search);const requestedPaper=params.get("paper");requestedUnit.current=params.get("unit")||"";requestedSubject.current=params.get("subject")||"";
    if(params.get("source")==="pyq"){setSource("pyq");const y=params.get("year");if(y&&/^\d{4}$/.test(y))setYear(y);}
    const eligible=exam.papers.filter(p=>p.subjects.length>0),allowed=eligible.map(p=>({id:p.id,name:paperLabel(exam,p),code:p.code}));
    const preferred=eligible.find(p=>p.subjects.some(s=>s.id===exam.selected_subject_id));const preferredSubject=preferred?.subjects.find(s=>s.id===exam.selected_subject_id);
    const requested=allowed.find(p=>p.id===requestedPaper||p.code===requestedPaper)?.id||window.sessionStorage.getItem("mm-practice-paper")||"";
    if(live){void recordFeature("build_test",exam.id);setExamId(exam.id);setExamName(exam.name);setPaperOptions(eligible);setPapers(allowed);setPreferredSubjectId(preferredSubject?.id||"");setPaper2Name(preferredSubject?.name||"");setPaperId(allowed.some(p=>p.id===requested)?requested:preferred?.id||allowed[0]?.id||"");if(!allowed.length)setError("No eligible papers or subjects are available.");window.sessionStorage.removeItem("mm-practice-paper");}
   }catch(loadError){
    if(live)setError(loadError instanceof Error?loadError.message:"Unable to load the practice builder. Please try again.");
   }finally{
    if(live)setLoading(false);
   }
  };
  void loadBuilder();
  return()=>{live=false;};
},[router,supabase]);

useEffect(()=>{const paper=paperOptions.find(p=>p.id===paperId);const rows=paper?.subjects||[];setSubjectOptions(rows);setUnits([]);setUnitIds([]);setUnitCounts({});setAvailable(0);setAvailabilityKey("");const selected=rows.find(s=>s.id===requestedSubject.current)||rows.find(s=>s.id===preferredSubjectId)||rows[0];requestedSubject.current="";setSubjectId(selected?.id||"");setSubjectName(selected?.name||"");setSubjectReadyForPaper(paperId);},[paperId,preferredSubjectId,paperOptions]);
 useEffect(()=>{if(!supabase||!subjectId){setUnits([]);setUnitIds([]);setUnitsLoading(false);return;}let live=true;setUnitsLoading(true);setUnitsReadyFor("");setUnits([]);setUnitIds([]);void(async()=>{
  const {data,error}=await db.from("units").select("id,name,unit_number").eq("subject_id",subjectId).eq("is_active",true).order("display_order");
  if(!live)return;
  if(error){setError(error.message);setUnits([]);}else {const list=(data||[]) as Row[];setUnits(list);setUnitsReadyFor(subjectId);if(requestedUnit.current){const match=list.find(u=>u.id===requestedUnit.current);if(match)setUnitIds([match.id]);requestedUnit.current="";}}
  setUnitsLoading(false);
 })();return()=>{live=false;};},[subjectId,supabase]);



 useEffect(()=>{if(!supabase||!subjectId||!units.length){setUnitCounts({});setUnitCountsLoading(false);return;}let live=true;setUnitCountsLoading(true);setUnitCounts({});void(async()=>{
  if(source==="pyq"){const {data,error}=await db.rpc("student_pyq_filter_options",{p_exam_id:examId,p_paper_id:paperId,p_subject_id:subjectId,p_units:[],p_year:year?Number(year):null});if(live){setUnitCounts(error?{}:data?.unit_counts||{});setUnitCountsLoading(false);if(error)setError(error.message);}return;}
  const entries=await Promise.all(units.map(async unit=>{let q=db.from("questions").select("id",{count:"exact",head:true}).eq("exam_id",examId).eq("paper_id",paperId).eq("subject_id",subjectId).eq("unit_id",unit.id).eq("status","approved");if(source==="pyq")q=q.eq("source_type","previous_year");if(source==="expected")q=q.eq("source_type","admin_created");const {count,error}=await q;return [unit.id,error?null:count??0] as const;}));
  if(live){setUnitCounts(Object.fromEntries(entries));setUnitCountsLoading(false);}
 })();return()=>{live=false;};},[supabase,examId,paperId,subjectId,units,source,year]);

 useEffect(()=>{if(!supabase||!examId||!paperId||!subjectId||subjectReadyForPaper!==paperId){setAvailable(0);setAvailableLoading(false);return;}let live=true;setAvailable(0);setAvailableLoading(true);void(async()=>{
  if(source==="pyq"){const {data,error}=await db.rpc("student_pyq_filter_options",{p_exam_id:examId,p_paper_id:paperId,p_subject_id:subjectId,p_units:unitIds,p_year:year?Number(year):null});if(live){setYears(error?[]:data?.years||[]);if(!error&&year&&!(data?.years||[]).includes(Number(year))){setYear("");return;}setAvailable(error?0:Number(data?.available||0));setAvailableLoading(false);setAvailabilityKey(JSON.stringify([examId,paperId,subjectId,unitIds,source,year]));if(error)setError(error.message);}return;}
  setYears([]);let q=db.from("questions").select("id",{count:"exact",head:true}).eq("exam_id",examId).eq("paper_id",paperId).eq("status","approved");
  if(subjectId)q=q.eq("subject_id",subjectId);
  if(unitIds.length)q=q.in("unit_id",unitIds);
  if(source==="pyq")q=q.eq("source_type","previous_year");
  if(source==="expected")q=q.eq("source_type","admin_created");
  const {count,error}=await q;if(live){setAvailable(error?0:count||0);setAvailableLoading(false);setAvailabilityKey(JSON.stringify([examId,paperId,subjectId,unitIds,source,year]));if(error)setError(error.message);}
 })();return()=>{live=false;};},[examId,paperId,subjectId,subjectReadyForPaper,unitIds,source,year,supabase]);

 const selectedPaper=papers.find(p=>p.id===paperId);
 const selectedUnits=units.filter(u=>unitIds.includes(u.id));
 const availabilityReady=availabilityKey===JSON.stringify([examId,paperId,subjectId,unitIds,source,year])&&!availableLoading;
 useFilterMotion("[data-mb-bank-availability]",availabilityKey,availabilityReady&&!loading&&!error);
 const actualCount=availabilityReady?Math.min(allAvailable?available:count,available,300):0;
 const suggestedMinutes=Math.max(1,actualCount||count);
 const minutes=manualTime===null?suggestedMinutes:Number(manualTime);
 const validTime=Number.isInteger(minutes)&&minutes>=1&&minutes<=360;
 const selectCount=(n:number)=>{setCount(n);setAllAvailable(false);setManualTime(null);};
 const adjustTime=(delta:number)=>setManualTime(String(Math.max(1,Math.min(360,(validTime?minutes:suggestedMinutes)+delta))));
 const canStart=!!paperId&&!!subjectId&&subjectReadyForPaper===paperId&&!unitsLoading&&unitsReadyFor===subjectId&&availabilityReady&&available>0&&actualCount>0&&validTime;
 const currentPaperLabel=selectedPaper?.name||"Select paper";
 const unitsLabel=unitIds.length?`${selectedUnits.length} of ${units.length} units selected`:"All units included";
 const sourceLabel=source==="pyq"?"PYQs":source==="expected"?"Expected":"All questions";
 async function start(){
  if(!canStart||!supabase||starting.current)return;
  starting.current=true;setBusy(true);setError("");
  try{
  const stage=paperOptions.find(p=>p.id===paperId)?.stage_id;if(!stage)throw Error("Exam stage unavailable.");
  const settings={mode:"custom_test",exam_id:examId,stage_id:stage,paper_ids:[paperId],subject_ids:[subjectId],unit_ids:unitIds,question_count:actualCount,duration_seconds:minutes*60,source,...(source==="pyq"&&year?{years:[Number(year)]}:{})};
  const key=JSON.stringify(settings);if(request.current?.key!==key)request.current={key,id:crypto.randomUUID()};
  const {data,error}=await db.rpc("student_start_assessment",{p_request:{...settings,request_id:request.current.id}});
  const result=data as {test_id?:string;attempt_id?:string;question_count?:number}|null;
  if(error||!result?.test_id||!result?.attempt_id)throw new Error(error?.message||"Could not prepare your practice test.");
  void recordFeature("build_test",examId,paperId,subjectId);const params=new URLSearchParams({test:result.test_id,attempt:result.attempt_id,minutes:String(minutes)});
  router.push("/practice/session?"+params.toString());
  }catch(e){setError(e instanceof Error?e.message:"Could not prepare your practice test.");starting.current=false;setBusy(false);}
 }
 return <PracticeShell>{loading?<MockMasterLoading variant="builder" title="Preparing your test builder" message="Loading your papers and units."/>:<main className="sbv2">
  <Link href="/practice" className="sbv2-back"><ArrowLeft size={16}/>Practice Centre</Link>
  <div className="sbv2-heading"><h1>Build Your Test</h1><span className="sbv2-exam">{examName||"Primary exam"}{subjectName?" · "+subjectName:""}</span></div>
  <section className="sbv2-panel sbv2-paper" aria-labelledby="sbv2-paper-label">
   <h2 id="sbv2-paper-label">Select paper</h2>
   <div className="sbv2-papers">{papers.map(p=><button type="button" key={p.id} disabled={busy} className="sbv2-paper-choice" aria-pressed={paperId===p.id} onClick={()=>{if(p.id===paperId)return;requestedUnit.current="";setPaperId(p.id);setSubjectReadyForPaper("");setUnitsReadyFor("");setUnits([]);setUnitCounts({});setUnitIds([]);setAvailable(0);setAvailabilityKey("");setUnitsOpen(false);setError("");}}><b>{p.name}</b><small>{paperOptions.find(x=>x.id===p.id)?.subjects.map(x=>x.name).join(" · ")||""}</small>{paperId===p.id&&<Check size={16} aria-hidden="true"/>}</button>)}</div>
  </section>
  {subjectOptions.length>1&&<section className="sbv2-panel"><label>Select subject<select aria-label="Select subject" value={subjectId} disabled={busy} onChange={e=>{const x=subjectOptions.find(s=>s.id===e.target.value);setSubjectId(x?.id||"");setSubjectName(x?.name||"");setUnits([]);setUnitIds([]);setUnitsReadyFor("");setAvailable(0);setAvailabilityKey("");requestedUnit.current="";}} style={{display:"block",width:"100%",padding:10,marginTop:7,border:"1px solid #dce3ef",borderRadius:8}}>{subjectOptions.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label></section>}
  {subjectReadyForPaper===paperId&&!subjectId&&<p className="sbv2-warning">Select your subject in <Link href="/profile">your profile</Link>.</p>}
  <div className="sbv2-columns">
   <section className="sbv2-panel sbv2-units" aria-label="Unit selection">
    <button type="button" className="sbv2-unit-toggle" aria-expanded={unitsOpen} aria-controls="sbv2-unit-body" onClick={()=>{captureUnits();setUnitsOpen(v=>!v)}}><span className="sbv2-toggle-icon"><Layers size={19} aria-hidden="true"/></span><span className="sbv2-toggle-copy"><strong>Select units</strong><small>{unitsLoading||subjectReadyForPaper!==paperId?"Loading units…":unitsLabel}</small></span><ChevronDown size={18} className="mb-m7-chevron" aria-hidden="true"/></button>
    <div id="sbv2-unit-body" className="sbv2-unit-body" data-open={unitsOpen}>
     <div className="sbv2-unit-heading"><h2>Select units</h2><button type="button" className="sbv2-textbtn" disabled={!units.length||unitsLoading||busy} onClick={()=>setUnitIds(unitIds.length===units.length?[]:units.map(u=>u.id))}>{units.length&&unitIds.length===units.length?"Reset to all":"Select all"}</button></div>
     <div className="sbv2-unit-grid" role="group" aria-label="Available syllabus units">{unitsLoading||subjectReadyForPaper!==paperId?<p className="sbv2-note" role="status">Loading units…</p>:units.length===0?<p className="sbv2-note">No units available for this selection.</p>:units.map(u=>{const selected=unitIds.includes(u.id);return <button type="button" key={u.id} disabled={busy} className="sbv2-unit" aria-pressed={selected} onClick={()=>setUnitIds(old=>old.includes(u.id)?old.filter(id=>id!==u.id):[...old,u.id])}><span className="sbv2-check" aria-hidden="true">{selected?<Check size={13}/>:null}</span><span className="sbv2-unit-name"><b>{u.name}</b><small>{unitCountsLoading?"Checking bank…":unitCounts[u.id]==null?"Count unavailable":unitCounts[u.id]!.toLocaleString("en-IN")+" questions"}</small></span></button>})}</div>
     <div className="sbv2-selection"><span>{unitsLabel}</span>{unitIds.length>0&&<button type="button" className="sbv2-textbtn" disabled={busy} onClick={()=>setUnitIds([])}>Reset to all</button>}</div>
     <button type="button" className="sbv2-apply" onClick={()=>{captureUnits();setUnitsOpen(false);requestAnimationFrame(()=>document.querySelector<HTMLElement>(".sbv2-unit-toggle")?.focus({preventScroll:true}))}}>Apply selection</button>
    </div>
   </section>
   <section className="sbv2-panel sbv2-settings" aria-label="Test settings">
    <h2>Test settings</h2>
    <div className="sbv2-field"><div className="sbv2-field-title"><strong>Question source</strong></div><div className="sbv2-source" role="group" aria-label="Question source">{[{value:"all",label:"All"},{value:"pyq",label:"PYQs"},{value:"expected",label:"Expected"}].map(option=><button type="button" key={option.value} disabled={busy} aria-pressed={source===option.value} onClick={()=>{setSource(option.value);setYear("");}}>{option.label}</button>)}</div></div>
    {source==="pyq"&&<div className="sbv2-field"><label>PYQ year<select aria-label="PYQ year" value={year} disabled={busy||availableLoading} onChange={e=>setYear(e.target.value)} style={{display:"block",width:"100%",padding:10,marginTop:7,border:"1px solid #dce3ef",borderRadius:8}}><option value="">All years</option>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label></div>}
    <div className="sbv2-field"><div className="sbv2-field-title"><strong>Questions</strong><small data-mb-bank-availability aria-live="polite">{!availabilityReady?"Checking bank…":available.toLocaleString("en-IN")+" in bank"}</small></div><div className="sbv2-counts" role="group" aria-label="Number of questions">{[10,25,50,100].map(n=><button type="button" key={n} disabled={busy} aria-pressed={!allAvailable&&count===n} onClick={()=>selectCount(n)}>{n}</button>)}</div><label className="sbv2-all"><input type="checkbox" disabled={busy||!availabilityReady||!available} checked={allAvailable} onChange={e=>{setAllAvailable(e.target.checked);setManualTime(null)}}/>Use all available (max. 300)</label>{availabilityReady&&!allAvailable&&available>0&&count>available&&<p className="sbv2-note" data-warning="true">Only {available} questions match your filters.</p>}</div>
    <div className="sbv2-field sbv2-duration-field"><label htmlFor="sbv2-minutes">Duration</label><div className="sbv2-duration"><button type="button" aria-label="Decrease duration by five minutes" disabled={busy||(validTime&&minutes<=1)} onClick={()=>adjustTime(-5)}><Minus size={18}/></button><input id="sbv2-minutes" type="number" min="1" max="360" step="1" disabled={busy} value={manualTime??String(suggestedMinutes)} aria-invalid={!validTime} aria-describedby="sbv2-duration-help" data-mb-field-state={validTime?"idle":"invalid"} onChange={e=>setManualTime(e.target.value)} onBlur={()=>{if(manualTime!==null&&!validTime){const n=Number(manualTime);setManualTime(String(Math.max(1,Math.min(360,Number.isFinite(n)?Math.floor(n):suggestedMinutes))))}}}/><button type="button" aria-label="Increase duration by five minutes" disabled={busy||(validTime&&minutes>=360)} onClick={()=>adjustTime(5)}><Plus size={18}/></button><span>min</span></div><p id="sbv2-duration-help" className="sbv2-note" data-mb-duration-error={!validTime}>{validTime?"Custom duration: 1–360 minutes.":"Enter a whole number from 1 to 360."}</p></div>
   </section>
  </div>
  <p className="sbv2-status" aria-live="polite">{!validTime?"Enter a duration between 1 and 360 minutes.":!subjectId&&subjectReadyForPaper===paperId?"Select a subject to continue.":!availabilityReady||unitsLoading?"Checking questions for your selection…":available===0?"No questions match this selection.":"Final question count may be lower if questions are reserved for live tests or unavailable."}</p>
  {error&&<p className="sbv2-error" role="alert">{error}</p>}
  <div className="sbv2-summary"><div className="sbv2-summary-copy"><span className="sbv2-summary-label">YOUR TEST</span><div className="sbv2-summary-meta"><b>{currentPaperLabel}</b><span>{unitIds.length?unitIds.length+" units":"All units"}</span><span>{sourceLabel}</span></div><div className="sbv2-summary-figures"><strong>{availabilityReady?actualCount:"—"} Qs</strong><span>·</span><strong>{validTime?minutes:"—"} min</strong></div></div><button type="button" className="sbv2-start" disabled={!canStart||busy} aria-busy={busy} onClick={()=>void start()}>{busy&&<FormSpinner/>}{busy?"Preparing…":"Start test"}<ArrowRight size={16} aria-hidden="true"/></button></div>
 </main>}</PracticeShell>;
}
