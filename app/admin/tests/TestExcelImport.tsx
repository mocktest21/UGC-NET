"use client";
import {useState,useRef,type ChangeEvent} from "react";
import * as XLSX from "xlsx";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
type DB=ReturnType<typeof createSupabaseBrowserClient>;
export type ExcelItem={question_key:string;patch:Record<string,string>;section_title:string;expected_kind?:string;expected_version?:string|null};
export type ExcelResult={row:number;question_key:string;kind:"new"|"reuse"|"invalid";version_id?:string;question_id?:string;marks?:number;negative_marks?:number;message?:string};
export type ExcelPlan={context:Record<string,string>;items:ExcelItem[];results:ExcelResult[]};
const formats=["single_mcq","matching","assertion_reason","multiple_statement","chronology","passage","data_interpretation","case_study","numerical"];
const fields=["question_format","question","option_a","option_b","option_c","option_d","correct_answer","explanation","stimulus","list_i","list_ii","assertion","reason","statements","unit","topic","difficulty","marks","negative_marks","source_label","source_year"];
const txt=(v:unknown)=>v==null?"":String(v);
const normalize=(r:Record<string,unknown>)=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k.trim().toLowerCase().replace(/\s+/g,"_"),txt(v)]));
function download(){
 const wb=XLSX.utils.book_new();const ws=XLSX.utils.aoa_to_sheet([["question_key",...fields,"passage_key","section_title"]]);ws["!cols"]=[{wch:40},...fields.map(f=>({wch:["question","explanation","stimulus","list_i","list_ii","assertion","reason","statements"].includes(f)?46:22})),{wch:22},{wch:22}];XLSX.utils.book_append_sheet(wb,ws,"Questions");
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([["passage_key","stimulus"]]),"Passages");
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([["Mock Buddy • Excel test builder"],["Select examination, paper and subject in Test Builder once."],["New question: leave question_key blank; supply question, options A–D, correct_answer A–D, and optional details."],["Existing question: enter its approved question_key alone (and optional section_title). To reuse by identical text, all supplied content must match the bank."],["question_format: "+formats.join(", ")],["Matching: enter list_i/list_ii; assertion_reason: assertion/reason; multiple_statement/chronology: statements."],["Reuse a passage_key from Passages; do not repeat text."],["Defaults: 2 marks, 0 negative, moderate difficulty. Existing records retain bank marks."],["New questions are saved as drafts in Question Bank when the test draft is saved. Publishing does not approve them for practice."],["Up to 300 total questions including manual selections. Image-only rows use the existing image manager before creating a test."]]),"Instructions");
 XLSX.writeFile(wb,"MockBuddy_Test_Builder.xlsx");
}
export default function TestExcelImport({db,examId,paperId,subjectId,subjects,selectedCount,selectedIds,plan,onPlan,onBusy,onPending,disabled}:{db:DB;examId:string;paperId:string;subjectId:string;subjects:{id:string;name:string}[];selectedCount:number;selectedIds:string[];plan:ExcelPlan|null;onPlan:(p:ExcelPlan|null)=>void;onBusy:(v:boolean)=>void;onPending:(v:boolean)=>void;disabled:boolean}){
 const [importSubject,setImportSubject]=useState(""),[source,setSource]=useState("admin_created"),[fileName,setFileName]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[items,setItems]=useState<ExcelItem[]>([]);
 const lock=useRef(false);const sid=subjectId||importSubject||(subjects.length===1?subjects[0].id:"");
 const context={exam_id:examId,paper_id:paperId,subject_id:subjectId,import_subject_id:sid,source_type:source};
 const reset=()=>{onPending(false);onPlan(null);setItems([]);setFileName("");setError("")};
 async function read(e:ChangeEvent<HTMLInputElement>){
  const file=e.target.files?.[0];e.target.value="";if(!file||lock.current)return;
  reset();onPending(true);setFileName(file.name);try{
   if(file.size>8*1024*1024)throw Error("Workbook exceeds 8 MB.");
   const wb=XLSX.read(await file.arrayBuffer(),{type:"array"});
   const sheet=wb.SheetNames.find(n=>n.trim().toLowerCase()==="questions");if(!sheet)throw Error("Use the Questions worksheet from the test template.");
   const raw=XLSX.utils.sheet_to_json<Record<string,unknown>>(wb.Sheets[sheet],{raw:false,defval:""});
   if(raw.length<1||raw.length+selectedCount>300)throw Error("Test must contain 1–300 total questions.");
   const shared=new Map<string,string>();const ps=wb.SheetNames.find(n=>n.trim().toLowerCase()==="passages");
   if(ps)for(const row of XLSX.utils.sheet_to_json<Record<string,unknown>>(wb.Sheets[ps],{raw:false,defval:""})){const n=normalize(row),k=n.passage_key?.trim(),v=n.stimulus?.trim();if(!k&&!v)continue;if(!k||!v||shared.has(k))throw Error("Passages require unique keys and text.");shared.set(k,v);}
   const allowed=new Set(["question_key",...fields,"passage_key","section_title"]);
   const next=raw.map((row,i)=>{const n=normalize(row);const unknown=Object.keys(n).filter(k=>!allowed.has(k)&&n[k].trim());if(unknown.length)throw Error("Row "+(i+2)+": unsupported fields "+unknown.join(", ")+". Use the Test Builder template.");
    if(n.passage_key?.trim()){const passage=shared.get(n.passage_key.trim());if(!passage)throw Error("Row "+(i+2)+": passage key not found.");if(n.stimulus?.trim()&&n.stimulus.trim()!==passage)throw Error("Row "+(i+2)+": conflicting passage.");n.stimulus=passage;}
    return {question_key:n.question_key?.trim()||"MB-"+crypto.randomUUID(),section_title:n.section_title?.trim()||"General",patch:Object.fromEntries(fields.filter(k=>n[k]?.trim()).map(k=>[k,n[k]]))};
   });
   setItems(next);
  }catch(e:any){setError(e?.message||"Could not read workbook")}
 }
 async function validate(){if(lock.current||!sid||!items.length)return;lock.current=true;setBusy(true);onBusy(true);setError("");onPlan(null);try{
  if(items.length+selectedCount>300)throw Error("Maximum 300 questions including manual selection.");
  const {data,error}=await db.rpc("admin_test_excel_workbook",{p_test:context,p_rows:items,p_selected:[],p_apply:false});
  if(error)throw error;const results=(data?.rows||[]) as ExcelResult[];if(results.length!==items.length)throw Error("Incomplete validation response.");
  const checked=results.map(r=>r.question_id&&selectedIds.includes(r.question_id)?{...r,kind:"invalid" as const,message:"Already selected manually; remove it from one source."}:r);
  onPlan({context,items:items.map((x,i)=>({...x,expected_kind:checked[i].kind,expected_version:checked[i].version_id||null})),results:checked});
 }catch(e:any){setError(e?.message||"Validation failed")}finally{lock.current=false;setBusy(false);onBusy(false)}}
 const same=!!plan&&Object.entries(context).every(([k,v])=>plan.context[k]===v);
 const invalid=plan?.results.filter(r=>r.kind==="invalid").length||0;
 return <div className="tb-excel"><div className="tb-excel-head"><div><h3>Import questions from Excel</h3><p>New questions enter the Question Bank automatically when you save the test draft.</p></div><button type="button" className="tb-secondary" disabled={disabled||busy} onClick={download}>Download Excel template</button></div>
 <div className="tb-grid2"><label>Import subject<select value={sid} disabled={disabled||busy||!!subjectId} onChange={e=>{setImportSubject(e.target.value);onPlan(null)}}><option value="">Select subject</option>{subjects.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Source type<select value={source} disabled={disabled||busy} onChange={e=>{setSource(e.target.value);onPlan(null)}}><option value="admin_created">Original / expected</option><option value="previous_year">Previous year</option><option value="imported">Imported</option><option value="other">Other</option></select></label></div>
 <label className="tb-excel-file">{fileName||"Choose test workbook (.xlsx)"}<input type="file" accept=".xlsx,.xls" disabled={disabled||busy||!examId||!paperId||!sid} onChange={read}/></label>
 <div className="tb-excel-actions"><button className="tb-secondary" disabled={disabled||busy||!items.length||!sid} onClick={()=>void validate()}>{busy?"Validating…":"Validate workbook ("+items.length+")"}</button>{fileName&&<button disabled={disabled||busy} onClick={reset}>Remove workbook</button>}</div>
 {error&&<p className="tb-error" role="alert">{error}</p>}
 {plan&&same&&<><div className="tb-excel-summary"><span>{plan.results.filter(r=>r.kind==="new").length} new</span><span>{plan.results.filter(r=>r.kind==="reuse").length} reused</span><span>{invalid} invalid</span></div><div className="tb-excel-report">{plan.results.map((r,i)=><div key={r.row} data-kind={r.kind}><b>{r.row+1}. {r.kind==="new"?"New":r.kind==="reuse"?"Reuse":"Invalid"}</b><span>{plan.items[i]?.patch.question||r.question_key}</span><small>{r.message||r.question_key}</small></div>)}</div><p>{invalid?"Correct invalid rows and upload again. No changes have been saved.":"Validated. Save test draft to attach all rows and create new bank drafts in one transaction."}</p></>}
 <small>New live-test questions cannot be approved for general practice while their published live window is pending or active. Existing bank questions may already have been seen by students.</small>
 </div>
}
