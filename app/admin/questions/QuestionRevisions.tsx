"use client";
import {useEffect,useState,useRef,type ChangeEvent} from "react";
import {ArrowLeft,History,ImagePlus,RefreshCw,ChevronLeft,ChevronRight,ExternalLink} from "lucide-react";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
type DB=ReturnType<typeof createSupabaseBrowserClient>;
type Asset={storage_bucket:string;storage_path:string;alt_text?:string;width?:number;height?:number};
type Part={text?:string;stem?:{text?:string};assets?:Asset[];id?:string};
type Version={id:string;version_number:number;created_at:string;prompt:Part;options:Part[];stimulus:Part|null;explanation:Part|null;default_marks:number;default_negative_marks:number;answer_key:{correct_option_id?:string}|null;question_type:string};
type HistoryData={question_id:string;question_key:string;status:string;updated_at:string;current_version_id:string;current:Version;versions:Version[];total:number};
const slots=[{id:"prompt",label:"Question"},{id:"stimulus",label:"Passage / stimulus"},{id:"A",label:"Option A"},{id:"B",label:"Option B"},{id:"C",label:"Option C"},{id:"D",label:"Option D"},{id:"explanation",label:"Explanation"}];
const part=(v:Version,s:string):Part|null=>s==="prompt"?v.prompt:s==="stimulus"?v.stimulus:s==="explanation"?v.explanation:v.options?.find(o=>o.id===s)||null;
const assets=(v:Version,s:string):Asset[]=>{const a=part(v,s)?.assets;return Array.isArray(a)?a.filter(x=>x?.storage_bucket==="Question Image"&&typeof x.storage_path==="string"):[]};
const date=(s:string)=>{const d=new Date(s);return Number.isFinite(d.valueOf())?d.toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"})+" IST":"—"};
function ImageTile({db,asset}:{db:DB;asset:Asset}){
 const [url,setUrl]=useState(""),[failed,setFailed]=useState(false);
 useEffect(()=>{let active=true;setUrl("");setFailed(false);void db.storage.from("Question Image").createSignedUrl(asset.storage_path,300).then(({data,error})=>{if(active){setUrl(data?.signedUrl||"");setFailed(!!error||!data?.signedUrl)}});return()=>{active=false};},[db,asset.storage_path]);
 return <div className="qst-revision-image">{url?<a href={url} target="_blank" rel="noreferrer"><img src={url} alt={asset.alt_text||"Question image"} onError={()=>setFailed(true)}/></a>:null}{failed?<small>Image unavailable. Refresh to retry.</small>:!url?<small>Loading preview…</small>:null}<small>{asset.alt_text||"Question image"}</small></div>;
}
export default function QuestionRevisions({db,questionId,onBack,onChanged}:{db:DB;questionId:string;onBack:()=>void;onChanged:()=>void}){
 const [data,setData]=useState<HistoryData|null>(null),[page,setPage]=useState(0),[revision,setRevision]=useState(0),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[tab,setTab]=useState<"images"|"history">("images"),[slot,setSlot]=useState("prompt"),[replacement,setReplacement]=useState(""),[file,setFile]=useState<File|null>(null),[preview,setPreview]=useState(""),[alt,setAlt]=useState(""),[selected,setSelected]=useState<Version|null>(null);
 const [pending,setPending]=useState<{path:string;expected:string;updatedAt:string;slot:string;oldPath:string;width:number;height:number;altText:string}|null>(null);
 const lock=useRef(false);
 useEffect(()=>{let active=true;setLoading(true);setError("");void(async()=>{try{const {data,error}=await db.rpc("admin_question_studio_history",{p_question_id:questionId,p_page:page});if(error)throw error;if(!data?.current)throw Error("Current version unavailable");if(active)setData(data as HistoryData);}catch(e:any){if(active){setData(null);setError(e?.message||"Version history unavailable")}}finally{if(active)setLoading(false)}})();return()=>{active=false};},[db,questionId,page,revision]);
 useEffect(()=>{if(!file){setPreview("");return;}const u=URL.createObjectURL(file);setPreview(u);return()=>URL.revokeObjectURL(u)},[file]);
 const reset=()=>{setFile(null);setReplacement("");setAlt("");setPending(null)};
 const refresh=()=>{setSelected(null);setPage(0);setRevision(r=>r+1)};
 const changed=(result:any)=>{setNotice("Version "+result.version_number+" saved. Previous versions and files retained.");setError("");reset();refresh();onChanged();};
 function choose(e:ChangeEvent<HTMLInputElement>){const f=e.target.files?.[0];e.target.value="";if(!f)return;if(!["image/png","image/jpeg","image/webp"].includes(f.type)||f.size<=0||f.size>5*1024*1024){setError("Choose a PNG, JPEG or WebP image of at most 5 MB.");return;}setFile(f);setPending(null);setAlt(f.name.replace(/\.[^.]+$/,"").slice(0,250));setError("")}
 async function mutate(action:"image"|"restore",payload:Record<string,unknown>,expected?:{version:string;updatedAt:string}){if(!data)throw Error("Question unavailable");const {data:result,error}=await db.rpc("admin_question_studio_revision",{p_question_id:questionId,p_expected_version:expected?.version||data.current_version_id,p_expected_updated_at:expected?.updatedAt||data.updated_at,p_action:action,p_payload:payload});if(error)throw error;if(!result?.version_id)throw Error("Revision was not confirmed");changed(result);}
 async function upload(){
  if(!data||(!file&&!pending)||lock.current||loading||data.status==="archived")return;
  if(!window.confirm((replacement?"Replace this image":"Attach this image")+"? A new version will be created. Approved questions return to review."))return;
  lock.current=true;setBusy(true);setError("");setNotice("");
  try{
   let uploaded=pending;
   if(!uploaded){
    if(!file)throw Error("Choose a file first");
    const bitmap=await createImageBitmap(file);const width=bitmap.width,height=bitmap.height;bitmap.close();
    if(width<1||height<1||width>8192||height>8192||width*height>25000000)throw Error("Image dimensions are too large (max 8192 pixels per side, 25 megapixels).");
    const ext=file.type==="image/png"?"png":file.type==="image/jpeg"?"jpg":"webp";
    const path="studio/"+questionId+"/"+crypto.randomUUID()+"."+ext;
    const {error}=await db.storage.from("Question Image").upload(path,file,{contentType:file.type,upsert:false});
    if(error)throw error;
    uploaded={path,expected:data.current_version_id,updatedAt:data.updated_at,slot,oldPath:replacement,width,height,altText:alt.trim()||"Question image"};setPending(uploaded);
   }
   await mutate("image",{slot:uploaded.slot,mode:uploaded.oldPath?"replace":"add",old_path:uploaded.oldPath,storage_path:uploaded.path,width:uploaded.width,height:uploaded.height,alt_text:uploaded.altText},{version:uploaded.expected,updatedAt:uploaded.updatedAt});
  }catch(e:any){setError((e?.message||"Image operation failed")+". If the upload completed but saving failed, refresh before retrying. No previous image was deleted.");}finally{lock.current=false;setBusy(false)}
 }
 async function remove(asset:Asset){if(!data||lock.current||loading||data.status==="archived"||pending)return;if(!window.confirm("Detach this image from the current question? The old file stays in earlier versions."))return;lock.current=true;setBusy(true);setError("");try{await mutate("image",{slot,mode:"remove",old_path:asset.storage_path})}catch(e:any){setError(e?.message||"Could not detach image")}finally{lock.current=false;setBusy(false)}}
 async function restore(v:Version){if(!data||lock.current||loading||data.status==="archived"||v.id===data.current_version_id)return;if(!window.confirm("Restore content and answer from version "+v.version_number+" as a new version? Current classification stays unchanged. Approved questions return to review."))return;lock.current=true;setBusy(true);setError("");try{await mutate("restore",{version_id:v.id})}catch(e:any){setError(e?.message||"Could not restore version")}finally{lock.current=false;setBusy(false)}}
 const blocked=busy||loading||!data||data.status==="archived";
 const currentAssets=data?assets(data.current,slot):[];
 const picked=selected||data?.current;
 return <section className="qst-panel qst-revisions">
  <div className="qst-panel-heading"><div><h3>Images & version history</h3><small>{data?.question_key||"Question workspace"} {data?" · Version "+data.current.version_number+" · "+data.status.replaceAll("_"," "):""}</small></div><div className="qst-inline"><button disabled={busy} onClick={onBack}><ArrowLeft size={16}/> Repository</button><button disabled={busy||loading} onClick={refresh} aria-label="Refresh versions"><RefreshCw size={16}/></button></div></div>
  <div className="qst-mode"><button disabled={busy||!!pending} aria-pressed={tab==="images"} onClick={()=>setTab("images")}><ImagePlus size={16}/> Images</button><button disabled={busy||!!pending} aria-pressed={tab==="history"} onClick={()=>{setTab("history");setSelected(null)}}><History size={16}/> History</button></div>
  {notice&&<p className="qst-notice" role="status">{notice}</p>}{error&&<p className="qst-alert" role="alert">{error}</p>}
  {loading?<p className="qst-empty">Loading versions…</p>:!data?<p className="qst-empty">Question unavailable. Refresh and try again.</p>:<>
   {data.status==="archived"&&<p className="qst-help">Archived questions are read-only. Restore to draft from the repository before making changes.</p>}
   {tab==="images"?<>
    <p className="qst-help">Images are attached to a saved question. Every change creates a new version. Original files are preserved for previous tests.</p>
    <label>Image location<select value={slot} disabled={blocked||!!pending} onChange={e=>{setSlot(e.target.value);reset()}}>{slots.map(s=><option key={s.id} value={s.id} disabled={["A","B","C","D"].includes(s.id)&&!part(data.current,s.id)}>{s.label} ({assets(data.current,s.id).length})</option>)}</select></label>
    {currentAssets.length?<div className="qst-revision-grid">{currentAssets.map((a,i)=><div className="qst-revision-card" key={a.storage_path+"-"+i}><ImageTile db={db} asset={a}/><div className="qst-inline"><button disabled={blocked||!!pending} onClick={()=>{setReplacement(a.storage_path);setFile(null);setAlt(a.alt_text||"")}}>Replace</button><button disabled={blocked||!!pending} onClick={()=>void remove(a)}>Detach</button></div></div>)}</div>:<p className="qst-empty">No images at this location.</p>}
    <div className="qst-revision-upload"><h4>{replacement?"Replace selected image":"Add an image"}</h4>{replacement&&!pending&&<button disabled={blocked} onClick={reset}>Cancel replacement</button>}
    {preview&&<img className="qst-upload-preview" src={preview} alt="Selected image preview"/>}
    <label className="qst-file"><ImagePlus size={17}/>{file?.name||"Choose PNG, JPG or WebP (max 5 MB)"}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={blocked||!!pending} onChange={choose}/></label>
    <label>Image description (alt text)<input value={alt} maxLength={250} disabled={blocked||!!pending} onChange={e=>setAlt(e.target.value)} placeholder="Describe the diagram, table or figure"/></label>
    <button className="qst-primary" disabled={blocked||(!file&&!pending)} onClick={()=>void upload()}>{busy?"Saving…":pending?"Retry attachment":replacement?"Replace image":"Upload & attach"}</button>
    {pending&&<><small className="qst-help">The file was uploaded but attachment has not been confirmed. Retry against the original version, or refresh to check current state before discarding. Unattached files are retained.</small><button disabled={busy} onClick={()=>{if(window.confirm("Discard pending attachment? Uploaded file remains in storage.")){reset();refresh()}}}>Discard pending attachment</button></>}
    </div>
   </>:<>
    <div className="qst-history-layout"><div className="qst-history-list"><small>{data.total} saved versions</small>{data.versions.map(v=><button type="button" key={v.id} aria-pressed={picked?.id===v.id} disabled={busy} onClick={()=>setSelected(v)}><span><b>Version {v.version_number}</b><small>{date(v.created_at)}</small></span>{v.id===data.current_version_id?<span className="qst-current-label">Current</span>:<ChevronRight size={15}/>}</button>)}<div className="qst-inline"><button disabled={busy||page===0} onClick={()=>{setSelected(null);setPage(p=>p-1)}}><ChevronLeft size={15}/> Newer</button><button disabled={busy||(page+1)*20>=data.total} onClick={()=>{setSelected(null);setPage(p=>p+1)}}>Older <ChevronRight size={15}/></button></div></div>
    {picked&&<div className="qst-version-preview"><div className="qst-panel-heading"><h4>Version {picked.version_number}</h4><small>{date(picked.created_at)}</small></div><p className="qst-version-question">{picked.prompt?.stem?.text||picked.prompt?.text||"Question text unavailable"}</p>{picked.stimulus?.text&&<p className="qst-version-stimulus">{picked.stimulus.text}</p>}{(picked.options||[]).map((o,i)=><div className="qst-version-option" data-correct={o.id===picked.answer_key?.correct_option_id} key={o.id||i}><b>{o.id||i+1}.</b> {o.text||"Image option"}{o.id===picked.answer_key?.correct_option_id&&<small>Correct</small>}</div>)}<b>Answer: {picked.answer_key?.correct_option_id||"Unavailable"}</b>{picked.explanation?.text&&<p className="qst-version-question">{picked.explanation.text}</p>}<small>Marks: {picked.default_marks} · Negative marks: {picked.default_negative_marks}</small>{slots.flatMap(s=>assets(picked,s.id).map((a,i)=><div key={s.id+"-"+a.storage_path+"-"+i} className="qst-history-image"><small>{s.label}</small><ImageTile db={db} asset={a}/></div>))}
    {picked.id!==data.current_version_id&&<><small className="qst-help">Restore creates a new version of the selected content, images, answer and marks. Current taxonomy and source metadata are not restored.</small><button className="qst-primary" disabled={blocked||!picked.answer_key} onClick={()=>void restore(picked)}><History size={16}/> Restore as new version</button></>}</div>}
    </div>
   </>}
  </>}
 </section>
}
