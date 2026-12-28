"use client";
import {useState,useEffect,useMemo,useCallback,useRef} from "react";
import {useRouter} from "next/navigation";
import * as XLSX from "xlsx";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import BrandLogo from "@/components/brand/BrandLogo";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import AdminNavigation from "../AdminNavigation";
import "../exams/exams.css";
import "./syllabus.css";

type Exam={id:string;name:string;code:string;is_active:boolean};
type Stage={id:string;exam_id:string;name:string;display_order:number};
type Paper={id:string;exam_id:string;stage_id:string;name:string;code:string;display_order:number;is_active:boolean};
type Subject={id:string;paper_id:string;name:string;code:string|null;display_order:number;is_active:boolean};
type Unit={id:string;subject_id:string;unit_number:number|null;name:string;code:string|null;description:string|null;display_order:number;is_active:boolean};
type Topic={id:string;unit_id:string;name:string;description:string|null;display_order:number;is_active:boolean};
type Counts={units:Record<string,number>;topics:Record<string,number>};
type ImportRow={source_row:number;unit_number:string;unit_name:string;topic_name:string;unit_code:string;unit_description:string;topic_description:string;unit_display_order:string;topic_display_order:string};
type Report={rows:{row:number;status:string;message:string|null}[];new_units:number;new_topics:number;existing_rows:number;errors:number;applied:boolean};
type Form={kind:"unit"|"topic";id:string|null;unit_id:string|null;name:string;code:string;description:string;unit_number:string;display_order:string;is_active:boolean};
const headers=["unit_number","unit_name","topic_name","unit_code","unit_description","topic_description","unit_display_order","topic_display_order"];
const emptyCounts:Counts={units:{},topics:{}};
const query=(key:string)=>new URLSearchParams(window.location.search).get(key)||"";
const byOrder=<T extends {display_order:number;name:string}>(a:T,b:T)=>a.display_order-b.display_order||a.name.localeCompare(b.name);
const byUnit=(a:Unit,b:Unit)=>a.display_order-b.display_order||(a.unit_number??999999)-(b.unit_number??999999)||a.name.localeCompare(b.name);
const label=(u:Unit)=>u.unit_number==null?"Unit":"Unit "+u.unit_number;
const positive=(v:string)=>/^[1-9][0-9]*$/.test(v)&&Number(v)<=2147483647;
const order=(v:string)=>/^[0-9]+$/.test(v)&&Number(v)<=2147483647;
const num=(n:number)=>n.toLocaleString("en-IN");
function formFor(kind:"unit"|"topic",parent:Unit|null,record?:Unit|Topic,next=1):Form{return {kind,id:record?.id||null,unit_id:kind==="topic"?parent?.id||null:null,name:record?.name||"",code:kind==="unit"?(record as Unit|undefined)?.code||"":"",description:record?.description||"",unit_number:kind==="unit"?String((record as Unit|undefined)?.unit_number??next):"",display_order:String(record?.display_order??next),is_active:record?.is_active??true};}
export default function SyllabusManager(){
 const router=useRouter(),[db]=useState(()=>createSupabaseBrowserClient());
 const [checking,setChecking]=useState(true),[admin,setAdmin]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [exams,setExams]=useState<Exam[]>([]),[stages,setStages]=useState<Stage[]>([]),[papers,setPapers]=useState<Paper[]>([]),[subjects,setSubjects]=useState<Subject[]>([]);
 const [examId,setExamId]=useState(()=>query("exam")),[stageId,setStageId]=useState(()=>query("stage")),[paperId,setPaperId]=useState(()=>query("paper")),[subjectId,setSubjectId]=useState(()=>query("subject"));
 const [units,setUnits]=useState<Unit[]>([]),[topics,setTopics]=useState<Topic[]>([]),[counts,setCounts]=useState<Counts>(emptyCounts),[loadedSubject,setLoadedSubject]=useState(""),[loading,setLoading]=useState(false),[revision,setRevision]=useState(0);
 const [unitId,setUnitId]=useState(""),[expanded,setExpanded]=useState(true),[search,setSearch]=useState(""),[showInactive,setShowInactive]=useState(true);
 const [form,setForm]=useState<Form|null>(null),[formError,setFormError]=useState(""),[busy,setBusy]=useState(false);
 const [importOpen,setImportOpen]=useState(false),[fileName,setFileName]=useState(""),[importRows,setImportRows]=useState<ImportRow[]>([]),[report,setReport]=useState<Report|null>(null),[importError,setImportError]=useState(""),[previewing,setPreviewing]=useState(false),[importing,setImporting]=useState(false);
 const formRef=useRef<HTMLDivElement>(null);
 const loadContext=useCallback(async()=>{
  async function all(table:string){const out:unknown[]=[];for(let start=0;;start+=1000){const {data,error}=await db.from(table).select("*").order("id").range(start,start+999);if(error)throw Error(error.message);out.push(...(data||[]));if(!data||data.length<1000)break;}return out;}
  const [e,s,p,u]=await Promise.all([all("exams"),all("exam_stages"),all("papers"),all("subjects")]);
  const ex=(e as Exam[]).sort((a,b)=>Number(b.is_active)-Number(a.is_active)||a.name.localeCompare(b.name));
  setExams(ex);setStages((s as Stage[]).sort(byOrder));setPapers((p as Paper[]).sort(byOrder));setSubjects((u as Subject[]).sort(byOrder));
 },[db]);
 useEffect(()=>{let alive=true;(async()=>{try{const {data,error}=await db.auth.getUser();if(!alive)return;if(error||!data.user){router.replace("/admin/login");return;}if(data.user.app_metadata?.role!=="admin")return;setAdmin(true);await loadContext();}catch(e){if(alive)setError(e instanceof Error?e.message:"Could not load academic structure.");}finally{if(alive)setChecking(false);}})();return()=>{alive=false;};},[db,router,loadContext]);
 const exam=exams.find(e=>e.id===examId)||exams[0];
 const stageOptions=stages.filter(s=>s.exam_id===exam?.id);
 const stage=stageOptions.find(s=>s.id===stageId)||stageOptions[0];
 const paperOptions=papers.filter(p=>p.stage_id===stage?.id);
 const paper=paperOptions.find(p=>p.id===paperId)||paperOptions[0];
 const subjectOptions=subjects.filter(s=>s.paper_id===paper?.id);
 const subject=subjectOptions.find(s=>s.id===subjectId)||subjectOptions[0];
 const activeSubject=subject?.id||"";
 const ready=!!activeSubject&&loadedSubject===activeSubject&&!loading;
 const context= [exam?.name,stageOptions.length>1?stage?.name:null,paper?.name,subject?.name].filter(Boolean).join(" · ");
 useEffect(()=>{if(!admin||!activeSubject){setUnits([]);setTopics([]);setCounts(emptyCounts);setLoadedSubject("");setLoading(false);return;}let alive=true;setLoading(true);setError("");(async()=>{try{
  async function all(table:string,column:string,values:string[]){const out:unknown[]=[];for(let k=0;k<values.length;k+=80){const chunk=values.slice(k,k+80);for(let start=0;;start+=1000){const {data,error}=await db.from(table).select("*").in(column,chunk).order("id").range(start,start+999);if(error)throw Error(error.message);out.push(...(data||[]));if(!data||data.length<1000)break;}}return out;}
  const [u,c]=await Promise.all([all("units","subject_id",[activeSubject]),db.rpc("admin_syllabus_question_counts",{p_subject_id:activeSubject})]);
  if(c.error)throw Error(c.error.message);const us=(u as Unit[]).sort(byUnit);const ts=(await all("topics","unit_id",us.map(x=>x.id)) as Topic[]).sort(byOrder);
  if(!alive)return;setUnits(us);setTopics(ts);setCounts(c.data as Counts||emptyCounts);setLoadedSubject(activeSubject);setUnitId(old=>us.some(x=>x.id===old)?old:us[0]?.id||"");
 }catch(e){if(alive){setLoadedSubject("");setError(e instanceof Error?e.message:"Could not load syllabus.");}}finally{if(alive)setLoading(false);}})();return()=>{alive=false;};},[db,admin,activeSubject,revision]);
 useEffect(()=>{if(!form)return;formRef.current?.focus();const before=document.body.style.overflow;document.body.style.overflow="hidden";return()=>{document.body.style.overflow=before;};},[!!form]);
 const visibleUnits=useMemo(()=>{const q=search.trim().toLowerCase();return units.filter(u=>(showInactive||u.is_active)&&(!q||[label(u),u.name,u.code||""].join(" ").toLowerCase().includes(q)||topics.some(t=>t.unit_id===u.id&&(showInactive||t.is_active)&&t.name.toLowerCase().includes(q))));},[units,topics,search,showInactive]);
 const unit=visibleUnits.find(u=>u.id===unitId)||visibleUnits[0];
 const unitTopics=topics.filter(t=>t.unit_id===unit?.id&&(showInactive||t.is_active));
 const blocked=busy||importing||previewing||!!form||importOpen;
 function resetView(){setUnitId("");setExpanded(true);setSearch("");setNotice("");setError("");}
 function switchExam(id:string){setExamId(id);setStageId("");setPaperId("");setSubjectId("");resetView();}
 function switchStage(id:string){setStageId(id);setPaperId("");setSubjectId("");resetView();}
 function switchPaper(id:string){setPaperId(id);setSubjectId("");resetView();}
 function switchSubject(id:string){setSubjectId(id);resetView();}
 const nextNumber=units.reduce((m,u)=>Math.max(m,u.unit_number||0),0)+1;
 function openUnit(u?:Unit){setForm(formFor("unit",null,u,nextNumber));setFormError("");}
 function openTopic(t?:Topic){if(!unit)return;const next=topics.filter(t=>t.unit_id===unit.id).reduce((m,t)=>Math.max(m,t.display_order),0)+1;setForm(formFor("topic",unit,t,next));setFormError("");}
 const change=<K extends keyof Form,>(key:K,value:Form[K])=>setForm(f=>f?{...f,[key]:value}:f);
 async function saveItem(f:Form,close=true){if(!ready||busy)return;setFormError("");setError("");setNotice("");
  const err=!f.name.trim()||f.name.trim().length>300?"Enter a name (up to 300 characters).":!order(f.display_order)?"Display order must be a non-negative integer.":f.kind==="unit"&&!positive(f.unit_number)?"Unit number must be a positive integer.":"";
  if(err){if(close)setFormError(err);else setError(err);return;}
  setBusy(true);
  try{const {data,error}=await db.rpc("admin_save_syllabus_item",{p_subject_id:activeSubject,p_kind:f.kind,p_id:f.id,p_unit_id:f.unit_id,p_values:{name:f.name.trim(),code:f.code.trim()||null,description:f.description.trim()||null,unit_number:f.kind==="unit"?Number(f.unit_number):null,display_order:Number(f.display_order),is_active:f.is_active}});if(error)throw Error(error.message);if(f.kind==="unit"&&typeof data==="string"){setUnitId(data);setExpanded(true);}if(close)setForm(null);setNotice((f.kind==="unit"?"Unit":"Topic")+" saved.");setRevision(n=>n+1);}
  catch(e){const msg=e instanceof Error?e.message:"Save failed.";if(close)setFormError(msg);else setError(msg);}finally{setBusy(false);}
 }
 function toggle(kind:"unit"|"topic",r:Unit|Topic){if(!ready||busy)return;const parent=kind==="topic"?unit||null:null;if(r.is_active&&!window.confirm("Deactivate "+r.name+"? Existing IDs, questions and history will be retained."))return;const f=formFor(kind,parent,r);void saveItem({...f,is_active:!r.is_active},false);}
 function workbook(data:(string|number)[][],suffix:string){if(!subject)return;const wb=XLSX.utils.book_new();const ws=XLSX.utils.aoa_to_sheet([headers,...data]);ws["!cols"]=headers.map((h,i)=>({wch:i===1||i===2?45:Math.max(16,h.length+3)}));XLSX.utils.book_append_sheet(wb,ws,"Syllabus");XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([["subject_id",subject.id],["context",context],["instructions","Do not change the selected subject. Blank topic_name creates/reuses a unit only. Import adds missing records; it does not overwrite existing records."]]),"Context");XLSX.writeFile(wb,"MockBuddy_"+(subject.code||subject.name).replace(/[^a-zA-Z0-9_-]/g,"_")+"_"+suffix+".xlsx");}
 function downloadTemplate(){workbook([],"Syllabus_Template");}
 function exportSyllabus(){const data:(string|number)[][]=[];for(const u of units){const ts=topics.filter(t=>t.unit_id===u.id);if(!ts.length)data.push([u.unit_number??"",u.name,"",u.code||"",u.description||"","",u.display_order,""]);else for(const t of ts)data.push([u.unit_number??"",u.name,t.name,u.code||"",u.description||"",t.description||"",u.display_order,t.display_order]);}workbook(data,"Syllabus_Export");}
 function openImport(){if(!ready)return;setFileName("");setImportRows([]);setReport(null);setImportError("");setImportOpen(true);}
 async function chooseFile(file:File){if(!subject||!ready||previewing||importing)return;const sid=subject.id;setFileName(file.name);setReport(null);setImportRows([]);setImportError("");setPreviewing(true);
  try{if(file.size>10*1024*1024)throw Error("Use an Excel file of 10 MB or less.");const wb=XLSX.read(await file.arrayBuffer(),{type:"array"});const ws=wb.Sheets.Syllabus||wb.Sheets[wb.SheetNames[0]];if(!ws)throw Error("No syllabus worksheet found.");
   if(wb.Sheets.Context){const metadata=XLSX.utils.sheet_to_json<string[]>(wb.Sheets.Context,{header:1,raw:false});const declared=metadata.find(r=>String(r[0]).trim()==="subject_id")?.[1];if(declared&&declared!==sid)throw Error("This workbook belongs to another subject. Select its original subject or use a new template.");}
   const matrix=XLSX.utils.sheet_to_json<unknown[]>(ws,{header:1,raw:false,defval:"",blankrows:true});const keys=(matrix.shift()||[]).map(x=>String(x).trim().toLowerCase().replace(/\s+/g,"_"));
   if(new Set(keys.filter(Boolean)).size!==keys.filter(Boolean).length)throw Error("Duplicate column names.");
   if(!["unit_number","unit_name","topic_name"].every(k=>keys.includes(k)))throw Error("Required columns: unit_number, unit_name, topic_name.");
   if(keys.some(k=>["exam_code","exam_name","paper_code","paper_name","subject_code","subject_name","stage_name"].includes(k)))throw Error("Use the new subject-specific template; full-hierarchy workbooks are not supported here.");
   const rows:ImportRow[]=matrix.map((r,i)=>({r,source_row:i+2})).filter(({r})=>r.some(v=>String(v??"").trim())).map(({r,source_row})=>{const get=(k:string)=>String(r[keys.indexOf(k)]??"").trim();return {source_row,unit_number:get("unit_number"),unit_name:get("unit_name"),topic_name:get("topic_name"),unit_code:get("unit_code"),unit_description:get("unit_description")||get("description"),topic_description:get("topic_description"),unit_display_order:get("unit_display_order")||get("display_order"),topic_display_order:get("topic_display_order")};});
   if(!rows.length||rows.length>2000)throw Error("Provide 1–2,000 non-empty syllabus rows.");
   setImportRows(rows);const {data,error}=await db.rpc("admin_import_subject_syllabus",{p_subject_id:sid,p_rows:rows,p_apply:false});if(error)throw Error(error.message);setReport(data as Report);
  }catch(e){setImportError(e instanceof Error?e.message:"Could not preview workbook.");}finally{setPreviewing(false);}
 }
 async function applyImport(){if(!ready||!report||report.errors||!importRows.length||importing||previewing)return;setImporting(true);setImportError("");try{const {data,error}=await db.rpc("admin_import_subject_syllabus",{p_subject_id:activeSubject,p_rows:importRows,p_apply:true});if(error)throw Error(error.message);const result=data as Report;setImportOpen(false);setNotice("Import complete: "+result.new_units+" new units, "+result.new_topics+" new topics. Existing records preserved.");setRevision(n=>n+1);}catch(e){setImportError(e instanceof Error?e.message:"Import failed; no partial records saved.");}finally{setImporting(false);}}
 function unitDetail(){if(!unit)return null;return <div className="sm-detail"><div className="ex-card-heading"><div><small className="sm-kicker">{label(unit)}</small><h2>{unit.name}</h2><p>{unit.code||"No code"}{unit.is_active?"":" · Inactive"}</p></div><button className="ex-secondary" disabled={blocked} onClick={()=>openUnit(unit)}>Edit unit</button></div>
  <div className="sm-facts"><div><small>Topics</small><b>{topics.filter(t=>t.unit_id===unit.id).length}</b></div><div><small>Mapped questions</small><b>{num(counts.units[unit.id]||0)}</b></div></div>
  {unit.description&&<p className="sm-description">{unit.description}</p>}
  <div className="sm-topic-heading"><h3>Topics</h3><button className="ex-link" disabled={blocked} onClick={()=>openTopic()}>＋ Add topic</button></div>
  {!unitTopics.length?<div className="sm-empty"><b>No topics {showInactive?"added yet":"to show"}</b><p>Add manually or import Excel.</p><button className="ex-primary" onClick={()=>openTopic()} disabled={blocked}>＋ Add topic</button></div>:unitTopics.map(t=><div className="sm-topic" key={t.id}><div><b>{t.name}</b><small>{num(counts.topics[t.id]||0)} mapped questions{t.is_active?"":" · Inactive"}</small></div><button className="ex-link" onClick={()=>openTopic(t)} disabled={blocked}>Edit</button><button className="sm-toggle" onClick={()=>toggle("topic",t)} disabled={blocked}>{t.is_active?"Deactivate":"Activate"}</button></div>)}
  <div className="sm-unit-actions"><button className="sm-toggle" onClick={()=>toggle("unit",unit)} disabled={blocked}>{unit.is_active?"Deactivate unit":"Activate unit"}</button><small>Existing question mappings and IDs are retained.</small></div>
 </div>;}
 if(checking)return <MockMasterLoading variant="admin" title="Loading syllabus manager"/>;
 if(!admin)return <main className="ex-denied"><BrandLogo size="wide"/><h1>Administrator access required</h1><button onClick={()=>router.replace("/admin/login")}>Go to admin login</button></main>;
 return <main className="ex-shell sm-shell"><AdminNavigation compactMenu onSignOut={async()=>{await db.auth.signOut();router.replace("/admin/login");}}/><div className="ex-main">
 <header className="ex-heading sm-header"><div><a className="sm-back" href={"/admin/exams/structure?exam="+encodeURIComponent(exam?.id||"")+"&stage="+encodeURIComponent(stage?.id||"")}>← Academic structure</a><h1>Syllabus Manager</h1><p>Manage units and topics for one subject.</p></div><div className="sm-header-actions"><button className="ex-secondary" disabled={!ready||blocked} onClick={exportSyllabus}>↓ Export Excel</button><button className="ex-primary" disabled={!ready||blocked} onClick={openImport}>↑ Import Excel</button></div></header>
 {error&&<div className="ex-alert" role="alert">{error}</div>}{notice&&<div className="ex-notice" role="status">{notice}</div>}
 <section className="ex-card sm-context"><div className="sm-context-summary"><small>Selected subject</small><b>{subject?.name||"Select a subject"}</b><span>{[exam?.name,stageOptions.length>1?stage?.name:null,paper?.name].filter(Boolean).join(" · ")}</span></div><div className="sm-context-fields"><label>Examination<select value={exam?.id||""} disabled={blocked} onChange={e=>switchExam(e.target.value)}>{exams.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>{stageOptions.length>1&&<label>Stage<select value={stage?.id||""} disabled={blocked} onChange={e=>switchStage(e.target.value)}>{stageOptions.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}<label>Paper<select value={paper?.id||""} disabled={blocked} onChange={e=>switchPaper(e.target.value)}>{!paperOptions.length&&<option value="">No papers</option>}{paperOptions.map(p=><option key={p.id} value={p.id}>{p.name}{p.is_active?"":" (inactive)"}</option>)}</select></label><label>Subject<select value={subject?.id||""} disabled={blocked} onChange={e=>switchSubject(e.target.value)}>{!subjectOptions.length&&<option value="">No subjects</option>}{subjectOptions.map(s=><option key={s.id} value={s.id}>{s.name}{s.is_active?"":" (inactive)"}</option>)}</select></label></div></section>
 {importOpen&&<section className="ex-card sm-import"><div className="ex-card-heading"><div><h2>Import syllabus Excel</h2><p>{context}</p></div><button className="ex-secondary" disabled={previewing||importing} onClick={()=>setImportOpen(false)}>Close</button></div><p>Download the template, add units and topics, then preview. Existing records are reused, not overwritten. One conflict blocks the entire import.</p><div className="sm-import-actions"><button className="ex-secondary" onClick={downloadTemplate}>↓ Download template</button><label className="sm-file">Choose Excel file<input type="file" accept=".xlsx,.xls" disabled={previewing||importing} onChange={e=>{const f=e.target.files?.[0];if(f)void chooseFile(f);e.target.value="";}}/></label></div>{fileName&&<small>{fileName}</small>}{previewing&&<p>Validating workbook…</p>}{importError&&<div className="ex-alert" role="alert">{importError}</div>}
 {report&&<><div className="sm-import-summary">{[["New units",report.new_units],["New topics",report.new_topics],["Existing rows",report.existing_rows],["Conflicts",report.errors]].map(([k,v])=><div key={String(k)}><small>{k}</small><b>{v}</b></div>)}</div><div className="sm-table-wrap"><table><thead><tr><th>Row</th><th>Unit</th><th>Topic</th><th>Validation</th></tr></thead><tbody>{report.rows.map((r,i)=><tr key={i}><td>{importRows[i]?.source_row??r.row}</td><td>{importRows[i]?.unit_number} · {importRows[i]?.unit_name}</td><td>{importRows[i]?.topic_name||"—"}</td><td className={r.status==="Conflict"?"sm-conflict":r.status==="New"?"sm-new":""}>{r.status}{r.message?" — "+r.message:""}</td></tr>)}</tbody></table></div><div className="sm-import-footer"><small>{report.errors?"Correct conflicts and upload again.":"All rows validated. Import will recheck before saving."}</small><button className="ex-primary" disabled={!!report.errors||importing||previewing} onClick={()=>void applyImport()}>{importing?"Importing…":"Confirm import"}</button></div></>}
 </section>}
 {!subject?<section className="ex-card sm-empty"><h2>No subject available</h2><p>Create papers and subjects in Academic Structure first.</p><a className="sm-back" href="/admin/exams/structure">Open Academic Structure →</a></section>:!ready?<section className="ex-card sm-empty"><p>{loading?"Loading subject syllabus…":"Syllabus could not be loaded."}</p><button className="ex-secondary" disabled={loading} onClick={()=>setRevision(n=>n+1)}>Refresh</button></section>:<>
 <div className="sm-toolbar"><div><h2>Units ({units.length})</h2><small>{topics.length} topics · {units.filter(u=>u.is_active).length} active units</small></div><button className="ex-primary" disabled={blocked} onClick={()=>openUnit()}>＋ Add unit</button></div>
 <div className="sm-filter"><input aria-label="Search units or topics" placeholder="Search units or topics…" value={search} onChange={e=>setSearch(e.target.value)}/><label><input type="checkbox" checked={showInactive} onChange={e=>setShowInactive(e.target.checked)}/> Show inactive</label><button className="ex-link" disabled={blocked} onClick={()=>{void loadContext().catch(e=>setError(e.message));setRevision(n=>n+1);}}>Refresh</button></div>
 <div className="sm-grid"><aside className="ex-card sm-units">{visibleUnits.map(u=><button className={"sm-unit-choice "+(unit?.id===u.id?"selected":"")} key={u.id} aria-pressed={unit?.id===u.id} onClick={()=>{setUnitId(u.id);setExpanded(true);}}><span>{u.unit_number??"—"}</span><div><b>{u.name}</b><small>{topics.filter(t=>t.unit_id===u.id).length} topics{u.is_active?"":" · Inactive"}</small></div></button>)}{!visibleUnits.length&&<p className="ex-muted">No matching units.</p>}</aside><section className="ex-card sm-desktop-detail">{unit?unitDetail():<div className="sm-empty"><b>No unit selected</b><p>Add a unit or change the search.</p></div>}</section></div>
 <div className="sm-phone-units">{visibleUnits.map(u=>{const open=unit?.id===u.id&&expanded;return <article className={"ex-card sm-phone-unit "+(open?"selected":"")} key={u.id}><button className="sm-unit-choice" aria-expanded={open} onClick={()=>{setExpanded(unit?.id===u.id?!expanded:true);setUnitId(u.id);}}><span>{u.unit_number??"—"}</span><div><b>{u.name}</b><small>{topics.filter(t=>t.unit_id===u.id).length} topics{u.is_active?"":" · Inactive"}</small></div><i>{open?"⌃":"⌄"}</i></button>{open&&unitDetail()}</article>;})}{!visibleUnits.length&&<p className="ex-muted">No matching units.</p>}</div>
 </>}
 </div>
 {form&&<div className="sm-overlay" onClick={()=>{if(!busy)setForm(null);}}><div className="sm-drawer" role="dialog" aria-modal="true" aria-labelledby="sm-form-title" tabIndex={-1} ref={formRef} onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==="Escape"&&!busy)setForm(null);}}><header><div><small>{context}</small><h2 id="sm-form-title">{form.id?"Edit":"Add"} {form.kind}</h2></div><button className="ex-secondary" aria-label="Close form" disabled={busy} onClick={()=>setForm(null)}>×</button></header><form onSubmit={e=>{e.preventDefault();void saveItem(form);}}><div className="sm-drawer-body"><div className="ex-fields"><label className="wide">Name *<input required maxLength={300} value={form.name} onChange={e=>change("name",e.target.value)}/></label>{form.kind==="unit"&&<><label>Unit number *<input inputMode="numeric" value={form.unit_number} onChange={e=>change("unit_number",e.target.value)}/></label><label>Unit code<input maxLength={80} value={form.code} onChange={e=>change("code",e.target.value)}/></label></>}<label>Display order<input inputMode="numeric" value={form.display_order} onChange={e=>change("display_order",e.target.value)}/></label><label className="wide">Description<textarea rows={4} maxLength={4000} value={form.description} onChange={e=>change("description",e.target.value)}/></label><label className="wide sm-check"><input type="checkbox" checked={form.is_active} onChange={e=>change("is_active",e.target.checked)}/>Active</label></div>{formError&&<div className="ex-alert" role="alert">{formError}</div>}</div><footer><button type="button" className="ex-secondary" disabled={busy} onClick={()=>setForm(null)}>Cancel</button><button type="submit" className="ex-primary" disabled={busy}>{busy?"Saving…":"Save "+form.kind}</button></footer></form></div></div>}
 </main>;
}
