"use client";
import {useRef,useState,type ChangeEvent} from "react";
import {Download,FileUp,ImagePlus,CheckCircle2} from "lucide-react";
import * as XLSX from "xlsx";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
type DB=ReturnType<typeof createSupabaseBrowserClient>;
type Mapping={question_key:string;filename:string;slot:string;alt_text:string};
type Entry=Mapping&{row:number;questionId?:string;versionId?:string;updatedAt?:string;width?:number;height?:number;status:"ready"|"invalid"|"saved"|"failed"|"not_saved";message:string;path?:string};
type Head={question_id:string;question_key:string;status:string;current_version_id:string;updated_at:string;current:{prompt:any;stimulus:any;explanation:any;options:any[]}};
const slots=["prompt","stimulus","A","B","C","D","explanation"];
const allowed=["image/png","image/jpeg","image/webp"];
const txt=(v:unknown)=>v==null?"":String(v).trim();
const part=(h:Head,s:string)=>s==="prompt"?h.current.prompt:s==="stimulus"?h.current.stimulus:s==="explanation"?h.current.explanation:h.current.options?.find(o=>o?.id===s);
function template(){const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([["question_key","filename","slot","alt_text"]]),"Image Mapping");XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([["Image Mapping · Mock Buddy"],["Use exact existing question_key and the exact image filename including extension."],["slot: prompt, stimulus, A, B, C, D, explanation."],["Select local image files separately. PNG, JPG or WebP, up to 5 MB each."],["Each row adds an image; replacements and detaching use Images & history."],["Do not repeat the same question key, filename and slot. Up to 100 rows per mapping."],["Each confirmed attachment creates a new question version. Existing tests keep their old versions."]]),"Instructions");XLSX.writeFile(wb,"MockBuddy_Image_Mapping.xlsx")}
function report(entries:Entry[]){const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(entries.map(({row,question_key,filename,slot,status,message,path})=>({row,question_key,filename,slot,status,message,uploaded_path:path||""}))),"Report");XLSX.writeFile(wb,"MockBuddy_Image_Report.xlsx")}
export default function BulkImageStudio({db,onChanged,onBusy}:{db:DB;onChanged:()=>void;onBusy:(busy:boolean)=>void}){
 const [mapping,setMapping]=useState<Mapping[]>([]),[workbook,setWorkbook]=useState(""),[files,setFiles]=useState<File[]>([]),[entries,setEntries]=useState<Entry[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState(""),[finished,setFinished]=useState(false);
 const lock=useRef(false);
 const begin=()=>{lock.current=true;setBusy(true);onBusy(true);setError("");setMessage("")};
 const end=()=>{lock.current=false;setBusy(false);onBusy(false)};
 async function read(e:ChangeEvent<HTMLInputElement>){const file=e.target.files?.[0];e.target.value="";if(!file||lock.current)return;setEntries([]);setMapping([]);setFinished(false);setError("");setWorkbook(file.name);try{if(file.size>2*1024*1024)throw Error("Mapping workbook exceeds 2 MB.");const wb=XLSX.read(await file.arrayBuffer(),{type:"array"});const sheet=wb.SheetNames.find(n=>n.trim().toLowerCase()==="image mapping");if(!sheet)throw Error("Use the Image Mapping worksheet from the template.");const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(wb.Sheets[sheet],{raw:false,defval:""});if(rows.length<1||rows.length>100)throw Error("Choose 1–100 mapping rows.");setMapping(rows.map(row=>{const n=Object.fromEntries(Object.entries(row).map(([k,v])=>[k.trim().toLowerCase().replace(/\s+/g,"_"),txt(v)]));const s=n.slot||"";return {question_key:n.question_key||"",filename:n.filename||"",slot:/^[a-d]$/i.test(s)?s.toUpperCase():s.toLowerCase(),alt_text:n.alt_text||""}}));}catch(e:any){setError(e?.message||"Cannot read mapping workbook")}}
 function choose(e:ChangeEvent<HTMLInputElement>){if(lock.current)return;setEntries([]);setFinished(false);setError("");setFiles(Array.from(e.target.files||[]));e.target.value=""}
 async function head(id:string):Promise<Head>{const {data,error}=await db.rpc("admin_question_studio_history",{p_question_id:id,p_page:0});if(error)throw error;if(!data?.current)throw Error("Current version unavailable");return data as Head}
 async function validate(){if(lock.current||!mapping.length||!files.length)return;begin();setEntries([]);setFinished(false);try{
  const fileMap=new Map<string,File>();for(const f of files){if(fileMap.has(f.name))throw Error("Duplicate selected filename: "+f.name);fileMap.set(f.name,f)}
  if(files.length>100||files.reduce((sum,f)=>sum+f.size,0)>100*1024*1024)throw Error("Select at most 100 files and 100 MB total.");
  const heads=new Map<string,Head>(),dimensions=new Map<string,{width:number;height:number}>(),seen=new Set<string>(),counts=new Map<string,number>(),out:Entry[]=[];
  for(let i=0;i<mapping.length;i++){const m=mapping[i],row=i+2;try{
   if(!m.question_key||!m.filename||!slots.includes(m.slot))throw Error("Missing question key, filename or valid slot");
   const key=JSON.stringify([m.question_key,m.filename,m.slot]);if(seen.has(key))throw Error("Repeated mapping");seen.add(key);
   const f=fileMap.get(m.filename);if(!f)throw Error("Exact filename not selected");
   if(!allowed.includes(f.type)||f.size<=0||f.size>5*1024*1024)throw Error("PNG, JPG or WebP only; max 5 MB");
   let size=dimensions.get(m.filename);if(!size){const b=await createImageBitmap(f);size={width:b.width,height:b.height};b.close();if(size.width<1||size.height<1||size.width>8192||size.height>8192||size.width*size.height>25000000)throw Error("Invalid image dimensions");dimensions.set(m.filename,size)}
   let h=heads.get(m.question_key);if(!h){const {data,error}=await db.from("questions").select("id,question_key").eq("question_key",m.question_key).maybeSingle();if(error)throw error;if(!data?.id)throw Error("Question key not found");h=await head(data.id);heads.set(m.question_key,h)}
   if(h.status==="archived")throw Error("Archived question; restore to draft first");
   const container=part(h,m.slot);if(["A","B","C","D"].includes(m.slot)&&!container)throw Error("Option does not exist");
   if(container&&typeof container!=="object")throw Error("Unsupported image container");if(container?.assets!=null&&!Array.isArray(container.assets))throw Error("Unsupported asset structure");
   const countKey=h.question_id+"|"+m.slot;const n=(counts.get(countKey)||0)+1;counts.set(countKey,n);if((container?.assets?.length||0)+n>20)throw Error("Maximum 20 assets per location");
   out.push({...m,row,questionId:h.question_id,versionId:h.current_version_id,updatedAt:h.updated_at,...size,status:"ready",message:"Validated"});
  }catch(e:any){out.push({...m,row,status:"invalid",message:e?.message||"Validation failed"})}}
  setEntries(out);setMessage(out.filter(x=>x.status==="ready").length+" ready; "+out.filter(x=>x.status==="invalid").length+" invalid. Nothing uploaded.");
 }catch(e:any){setError(e?.message||"Validation failed")}finally{end()}}
 async function apply(){if(lock.current||finished||!entries.length||entries.some(x=>x.status!=="ready"))return;if(!window.confirm("Upload and attach "+entries.length+" images? Every attachment creates a new version. Existing files and test snapshots remain unchanged."))return;begin();const current=new Map<string,{version:string;updatedAt:string}>();const results=entries.map(x=>({...x}));let saved=0;try{
  for(let i=0;i<results.length;i++){const x=results[i];try{const id=x.questionId!;const h=await head(id);const expected=current.get(id)||{version:x.versionId!,updatedAt:x.updatedAt!};if(h.current_version_id!==expected.version||h.updated_at!==expected.updatedAt)throw Error("Question changed since validation; stop and revalidate remaining rows");
   const f=files.find(f=>f.name===x.filename);if(!f)throw Error("File unavailable");const ext=f.type==="image/png"?"png":f.type==="image/jpeg"?"jpg":"webp";const path="studio/"+id+"/"+crypto.randomUUID()+"."+ext;x.path=path;
   const {error:uploadError}=await db.storage.from("Question Image").upload(path,f,{contentType:f.type,upsert:false});if(uploadError)throw uploadError;
   const {data,error}=await db.rpc("admin_question_studio_revision",{p_question_id:id,p_expected_version:expected.version,p_expected_updated_at:expected.updatedAt,p_action:"image",p_payload:{slot:x.slot,mode:"add",storage_path:path,width:x.width,height:x.height,alt_text:x.alt_text||f.name.slice(0,250)}});
   if(error)throw error;if(!data?.version_id)throw Error("Attachment confirmation unavailable");x.status="saved";x.message="Saved as version "+data.version_number;saved++;setEntries(results.map(r=>({...r})));
   const fresh=await head(id);if(fresh.current_version_id!==data.version_id)throw Error("Question changed immediately after saving; stop and verify");current.set(id,{version:fresh.current_version_id,updatedAt:fresh.updated_at});
  }catch(e:any){if(x.status!=="saved")x.status="failed";x.message=(x.status==="saved"?"Saved; subsequent check failed: ":"Attachment not confirmed: ")+(e?.message||"Operation stopped");for(let j=i+1;j<results.length;j++){results[j].status="not_saved";results[j].message="Not attempted"}throw e}}
  setMessage(saved+" images attached successfully.");
 }catch(e:any){setError(saved+" attachments confirmed before stopping. Review the report and check Images & history before retrying any uncertain row. Uploaded but unattached files are retained. "+(e?.message||""))}finally{setEntries(results.map(r=>({...r})));setFinished(true);onChanged();end()}}
 return <section className="qst-panel">
  <div className="qst-panel-heading"><div><h3>Bulk image mapping</h3><small>Attach files to saved questions by exact question key. No manual storage paths.</small></div><button disabled={busy} onClick={template}><Download size={16}/> Mapping Excel</button></div>
  <div className="qst-excel-grid"><div><h4>1. Upload mapping workbook</h4><p>Fill question_key, filename, slot and optional image description.</p><label className="qst-file"><FileUp size={17}/>{workbook||"Choose mapping Excel"}<input type="file" accept=".xlsx,.xls" disabled={busy} onChange={read}/></label><small>{mapping.length} mapping rows</small></div><div><h4>2. Select image files</h4><p>Use exact filenames from the workbook. Files are not uploaded during validation.</p><label className="qst-file"><ImagePlus size={17}/>{files.length?files.length+" files selected":"Choose images"}<input type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={choose}/></label></div></div>
  <small className="qst-help">Adds only. For replacement or removal, use Images & history. Maximum 100 rows, 5 MB per image. Each attachment saves separately; do not navigate away while saving.</small>
  {error&&<p role="alert" className="qst-alert">{error}</p>}{message&&<p role="status" className="qst-notice">{message}</p>}
  <div className="qst-footer"><button disabled={busy||!mapping.length||!files.length||finished} onClick={()=>void validate()}><CheckCircle2 size={16}/> Validate mapping</button>{entries.length>0&&<button disabled={busy} onClick={()=>report(entries)}><Download size={16}/> Download report</button>}</div>
  {entries.length>0&&<><div className="qst-report-list">{entries.map(e=><div key={e.row}><span data-status={e.status==="ready"||e.status==="saved"?"new":e.status==="invalid"||e.status==="failed"?"invalid":"unchanged"}>{e.status.replaceAll("_"," ")}</span><div><b>Row {e.row} · {e.question_key}</b><small>{e.filename} · {e.slot}</small><small>{e.message}</small></div></div>)}</div><div className="qst-footer"><small>{finished?"Finished. Download report before starting another mapping.":"Only fully validated mappings can be applied."}</small><button className="qst-primary" disabled={busy||finished||entries.some(e=>e.status!=="ready")} onClick={()=>void apply()}>{busy?"Working…":"Confirm & attach images"}</button></div></>}
 </section>
}
