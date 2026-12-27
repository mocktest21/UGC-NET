"use client";

import Link from "next/link";
import {useCallback,useEffect,useMemo,useRef,useState,type CSSProperties} from "react";
import {useRouter} from "next/navigation";
import {Activity,ArrowLeft,ArrowRight,Bookmark,BookOpen,Check,CheckCircle2,ChevronRight,Clock3,Grid3X3,MinusCircle,RefreshCw,Target,X,XCircle,ZoomIn} from "lucide-react";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import PracticeShell from "../PracticeShell";
import "./result.css";

type Attempt={id:string;test_id:string;attempt_number:number;score:number|null;max_score:number|null;accuracy:number|null;correct_count:number;incorrect_count:number;unanswered_count:number;questions_attempted?:number;time_taken_seconds:number|null;submitted_at:string|null};
type Q={question_id:string;bank_question_id?:string;position:number;question_type:string;prompt:any;stimulus:any;options:any[];explanation:any;response:any;is_correct:boolean|null;awarded_marks:number|null;marks:number|null;negative_marks:number|null;answer_key:any};
type ResultData={attempt:Attempt;test:{id:string;title:string;mode:string;show_solutions:boolean;source_live_test_id:string|null};questions:Q[];history:Attempt[]};
type Meta={question_id:string;bank_question_id?:string;unit_id?:string|null;unit?:string|null;topic_id?:string|null;topic?:string|null;paper?:string|null;difficulty?:string|null};
type Segment={question_id:string;start_ms:number;end_ms:number};
type Diagnostics={duration_seconds:number|null;elapsed_seconds:number|null;metadata:Meta[];segments:Segment[]};
type Status="correct"|"incorrect"|"skipped"|"ungraded";
type Speed="fast-correct"|"slow-correct"|"fast-incorrect"|"slow-incorrect";
type Filter="all"|Status|Speed;
type Tab="performance"|"time"|"solutions";
type Sort="number"|"longest"|"shortest";
type Item={q:Q;index:number;meta?:Meta;status:Status;seconds:number|null;loss:number|null;speed:Speed|null};
const finite=(v:unknown):number|null=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?null:Number(v);
const fmt=(v:unknown,d=1)=>{const n=finite(v);return n===null?"—":new Intl.NumberFormat("en-IN",{maximumFractionDigits:d}).format(n)};
const pct=(a:number|null,b:number|null)=>a!==null&&b!==null&&b>0?a/b*100:null;
const ptext=(n:unknown)=>finite(n)===null?"—":fmt(n)+"%";
const clock=(v:unknown)=>{const n=finite(v);if(n===null||n<0)return "—";const s=Math.round(n),h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=s%60;return h?h+"h "+m+"m":m?m+"m "+String(r).padStart(2,"0")+"s":r+"s"};
const hasResponse=(v:any):boolean=>v!==null&&v!==undefined&&(typeof v==="string"?v.trim().length>0:Array.isArray(v)?v.length>0:typeof v==="object"?Object.keys(v).length>0:true);
const statusOf=(q:Q):Status=>!hasResponse(q.response)?"skipped":q.is_correct===true?"correct":q.is_correct===false?"incorrect":"ungraded";
const statusLabel:Record<Status,string>={correct:"Correct",incorrect:"Incorrect",skipped:"Skipped",ungraded:"Ungraded"};
const colors:Record<Status,string>={correct:"#15803d",incorrect:"#b91c1c",skipped:"#b45309",ungraded:"#94a3b8"};
const speeds:{id:Speed;label:string;tone:string;hint:string}[]=[{id:"fast-correct",label:"Fast & Correct",tone:"correct",hint:"Efficient solving"},{id:"slow-correct",label:"Slow & Correct",tone:"blue",hint:"Practise solving speed"},{id:"fast-incorrect",label:"Fast & Incorrect",tone:"skipped",hint:"Review quick responses"},{id:"slow-incorrect",label:"Slow & Incorrect",tone:"incorrect",hint:"Priority review"}];
const textOf=(v:any):string=>typeof v==="string"?v:typeof v?.text==="string"?v.text:typeof v?.stem?.text==="string"?v.stem.text:typeof v?.content==="string"?v.content:"";
const answerOf=(key:any)=>key?.correct_option_id??key?.correct_option_ids??key?.correct_answer??key?.answer??key;
const optionId=(o:any,i:number)=>String(o?.id??o?.value??i);
const optionText=(o:any)=>textOf(o)||String(o?.label??o?.value??"");
function displayAnswer(value:any,options:any[]):string{
 if(!hasResponse(value))return "Not answered";
 if(Array.isArray(value))return value.map(x=>displayAnswer(x,options)).join(", ");
 if(typeof value==="object")return JSON.stringify(value);
 const i=options.findIndex((o,j)=>optionId(o,j)===String(value));
 return i>=0?String.fromCharCode(65+i)+". "+(optionText(options[i])||String(value)):String(value);
}
const nice=(s:string)=>s.replace(/_/g," ").replace(/\b\w/g,x=>x.toUpperCase());
const sum=(ns:number[])=>ns.reduce((a,b)=>a+b,0);
const displayTitle=(title:string)=>{
 const raw=title.trim(),base=raw.replace(/^(?:Reattempt\s*·\s*)+/i,"");
 const generated=base.replace(/\s*·\s*\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?$/,"");
 if(/^(?:Personalised Practice|Smart Practice)$/i.test(generated))return "Smart Practice";
 if(/^(?:Quick Practice|Quick Drill)(?:\s*·\s*\d+ Questions?)?$/i.test(generated))return "Quick Drill";
 if(/^(?:Unit Focus Practice|Unit-wise Practice|Unit Drill)$/i.test(generated))return "Unit Drill";
 if(/^(?:Weak Area Practice|Weak Topic Practice|Smart Quiz|Target Drill)$/i.test(generated))return "Target Drill";
 if(/^(?:PYQ Practice|PYQ Drill)$/i.test(generated))return "PYQ Drill";
 if(/^(?:Full Length Mock Test|Full Length Test|Full Mock)(?:\s+\d+)?$/i.test(generated))return generated.replace(/^Full Length (?:Mock )?Test/i,"Full Mock");
 if(/^(?:Live Test|Live Mock)(?:\s+\d+)?$/i.test(generated))return generated.replace(/^Live Test/i,"Live Mock");
 return raw||"Test result";
};
const dateOf=(v:string|null)=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"}).format(new Date(v)):"";
type Group={key:string;name:string;items:Item[];correct:number;incorrect:number;skipped:number;ungraded:number;accuracy:number|null;loss:number|null;seconds:number|null;timed:number;timedMarks:number|null};
function groupItems(items:Item[],by:"unit"|"topic"|"difficulty"|"type"):Group[]{
 const map=new Map<string,{name:string;items:Item[]}>();
 for(const item of items){
  const m=item.meta;
  const label=by==="unit"?m?.unit:by==="topic"?m?.topic:by==="difficulty"?m?.difficulty:item.q.question_type;
  const key=by==="unit"?m?.unit_id||m?.unit:by==="topic"?m?.topic_id||m?.topic:label;
  const k=key?String(key):"__unclassified";
  const name=label?((by==="unit"||by==="topic")&&m?.paper?m.paper+" · "+label:by==="difficulty"||by==="type"?nice(label):label):"Unclassified";
  if(!map.has(k))map.set(k,{name,items:[]});map.get(k)!.items.push(item);
 }
 return Array.from(map.entries()).map(([key,{name,items:qs}]):Group=>{
  const correct=qs.filter(x=>x.status==="correct").length,incorrect=qs.filter(x=>x.status==="incorrect").length,skipped=qs.filter(x=>x.status==="skipped").length,ungraded=qs.filter(x=>x.status==="ungraded").length;
  const timed=qs.filter(x=>x.seconds!==null);
  return {key,name,items:qs,correct,incorrect,skipped,ungraded,accuracy:pct(correct,correct+incorrect),loss:qs.every(x=>x.loss!==null)?sum(qs.map(x=>x.loss!)):null,seconds:timed.length?sum(timed.map(x=>x.seconds!)):null,timed:timed.length,timedMarks:timed.length&&timed.every(x=>finite(x.q.awarded_marks)!==null)?sum(timed.map(x=>Number(x.q.awarded_marks))):null};
 }).sort((a,b)=>(b.loss??-1)-(a.loss??-1)||b.items.length-a.items.length||a.name.localeCompare(b.name));
}
function Panel({title,subtitle,children}:{title:string;subtitle?:string;children:React.ReactNode}){return <section className="rs3-panel"><div className="rs3-panel-head"><div><h2>{title}</h2>{subtitle&&<small>{subtitle}</small>}</div></div>{children}</section>}
function Bar({value,tone="blue",label}:{value:number|null;tone?:string;label:string}){return <div className="rs3-bar rs3-visual-bar" data-tone={tone} role="img" aria-label={label}><span style={{width:Math.max(0,Math.min(100,value??0))+"%"}}/></div>}
function Stacked({parts,total,label,format}:{parts:{label:string;tone:string;v:number}[];total:number;label:string;format:(v:number)=>string}){return <div className="rs3-stacked"><div className="rs3-bar rs3-stacked-bar" role="img" aria-label={label+": "+parts.map(p=>p.label+" "+format(p.v)).join(", ")}>{parts.filter(p=>p.v>0&&total>0).map(p=><span key={p.label} data-tone={p.tone} style={{width:Math.min(100,p.v/total*100)+"%"}}/>)}</div><div className="rs3-stacked-legend">{parts.map(p=><div key={p.label} data-tone={p.tone}><small><i/>{p.label}</small><strong>{format(p.v)}</strong></div>)}</div></div>}
function Detail({label,children}:{label:string;children:React.ReactNode}){return <details className="rs3-detail"><summary>{label}<ChevronRight size={16}/></summary><div>{children}</div></details>}
function Empty({children}:{children:React.ReactNode}){return <p className="rs3-empty">{children}</p>}
function Metric({value,label,tone,Icon}:{value:React.ReactNode;label:string;tone:string;Icon:typeof CheckCircle2}){return <div className="rs3-metric"><span className="rs3-icon" data-tone={tone}><Icon size={20} aria-hidden="true"/></span><div><strong>{value}</strong><small>{label}</small></div></div>}
export default function PracticeResultPage(){
 const router=useRouter();
 const [attemptId,setAttemptId]=useState("");
 const [data,setData]=useState<ResultData|null>(null),[diagnostics,setDiagnostics]=useState<Diagnostics|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const [tab,setTab]=useState<Tab>("performance"),[filter,setFilter]=useState<Filter>("all"),[sort,setSort]=useState<Sort>("number"),[scope,setScope]=useState<string[]|null>(null),[scopeLabel,setScopeLabel]=useState(""),[selected,setSelected]=useState<string|null>(null);
 const [studentId,setStudentId]=useState(""),[bookmarked,setBookmarked]=useState<string[]>([]),[assetUrls,setAssetUrls]=useState<Record<string,string>>({});
 const [allSlow,setAllSlow]=useState(false),[chartMode,setChartMode]=useState<"questions"|"timeline">("questions"),[groupBy,setGroupBy]=useState<"unit"|"topic"|"difficulty"|"type">("unit");
 const [fontSize,setFontSize]=useState(16),[image,setImage]=useState<{src:string;alt:string}|null>(null),[zoom,setZoom]=useState(100);
 const paletteDialog=useRef<HTMLDialogElement>(null),imageDialog=useRef<HTMLDialogElement>(null),lock=useRef(false),bookmarkLock=useRef(new Set<string>()),mainRef=useRef<HTMLElement>(null);
 useEffect(()=>{const id=new URLSearchParams(window.location.search).get("attempt")||"";setAttemptId(id);if(!id){setError("Attempt reference is missing. Open a completed test from Practice Centre or Analytics.");setLoading(false);}},[]);
 const load=useCallback(async()=>{
  if(!attemptId||lock.current)return;lock.current=true;setLoading(true);setError("");setNotice("");
  try{
   const db=createSupabaseBrowserClient();const {data:auth,error:authError}=await db.auth.getUser();if(authError)throw new Error("Unable to verify your session.");if(!auth.user){router.replace("/login");return;}setStudentId(auth.user.id);
   const {data:raw,error:resultError}=await db.rpc("student_get_attempt_result",{p_attempt_id:attemptId});if(resultError||!raw)throw new Error(resultError?.message||"Result unavailable.");
   const result=raw as ResultData;result.questions=Array.isArray(result.questions)?result.questions.slice().sort((a,b)=>a.position-b.position):[];
   // Metadata and timing are optional: a missing migration must not prevent ordinary result review.
   const [detail,links,config]=await Promise.all([
    db.rpc("student_get_attempt_diagnostics",{p_attempt_id:attemptId}),
    db.from("test_questions").select("id,question_id").eq("test_id",result.attempt.test_id),
    db.from("tests").select("duration_seconds,result_visibility,ends_at,mode,show_solutions").eq("id",result.attempt.test_id).maybeSingle()
   ]);
   const cfg=config.error?null:config.data;
   const permitted=Boolean(result.test.show_solutions)&&(!cfg||cfg.show_solutions!==false)&&(result.test.mode==="practice"||Boolean(cfg&&(cfg.result_visibility==="immediate"||cfg.result_visibility==="after_submission"||cfg.result_visibility==="after_window"&&cfg.ends_at&&Date.parse(cfg.ends_at)<=Date.now())));
   result.test.show_solutions=permitted;
   if(!permitted)result.questions=result.questions.map(q=>({...q,answer_key:null,explanation:null,is_correct:null,awarded_marks:null}));
   let diag:Diagnostics|null=!detail.error&&detail.data?detail.data as Diagnostics:null;
   if(diag){diag={...diag,metadata:Array.isArray(diag.metadata)?diag.metadata:[],segments:Array.isArray(diag.segments)?diag.segments:[]};}
   else if(cfg){diag={duration_seconds:finite(cfg.duration_seconds),elapsed_seconds:finite(result.attempt.time_taken_seconds),metadata:[],segments:[]};}
   const bank=new Map<string,string>();
   for(const x of links.data||[])if(x.id&&x.question_id)bank.set(x.id,x.question_id);
   for(const x of diag?.metadata||[])if(x.bank_question_id)bank.set(x.question_id,x.bank_question_id);
   result.questions=result.questions.map(q=>({...q,bank_question_id:bank.get(q.question_id)}));
   setDiagnostics(diag);setData(result);setLoading(false);
   // Secondary assets/bookmarks must never block the scorecard.
   const ids=[...new Set([...bank.values()])];
   if(ids.length&&permitted){const saved=await db.from("bookmarks").select("question_id").eq("student_id",auth.user.id).in("question_id",ids);if(!saved.error)setBookmarked((saved.data||[]).map(x=>x.question_id));else setNotice("Bookmarks are temporarily unavailable.");}
   if(permitted){
    const assets=result.questions.flatMap(q=>[...(q.prompt?.assets||[]),...(q.stimulus?.assets||[]),...(q.explanation?.assets||[]),...(q.options||[]).flatMap(o=>o?.assets||[])]);
    const paths=[...new Set(assets.filter(x=>x?.storage_path).map(x=>String(x.storage_path)))];
    const signed=await Promise.all(paths.map(async path=>{const {data:s}=await db.storage.from("Question Image").createSignedUrl(path,7200);return s?.signedUrl?[path,s.signedUrl] as const:null;}));
    const urls:Record<string,string>={};for(const entry of signed)if(entry)urls[entry[0]]=entry[1];setAssetUrls(urls);
   }
  }catch(e){setError(e instanceof Error?e.message:"Could not load your test result.");}finally{lock.current=false;setLoading(false);}
 },[attemptId,router]);
 useEffect(()=>{if(attemptId)void load();},[attemptId,load]);
 const setView=(value:Tab)=>{setTab(value);requestAnimationFrame(()=>mainRef.current?.scrollIntoView({block:"start",behavior:"instant" as ScrollBehavior}));};
 const reattempt=async()=>{if(!data||busy||data.test.mode!=="practice")return;setBusy(true);setNotice("");try{const {data:next,error}=await createSupabaseBrowserClient().rpc("student_reattempt_test",{p_attempt_id:data.attempt.id});if(error||!next)throw new Error(error?.message||"Could not create a new test.");const n=next as {test_id:string;attempt_id:string;duration_seconds:number};if(!n.test_id||!n.attempt_id)throw new Error("New attempt unavailable.");router.push("/practice/session?"+new URLSearchParams({test:n.test_id,attempt:n.attempt_id,minutes:String(Math.ceil(n.duration_seconds/60))}));}catch(e){setNotice(e instanceof Error?e.message:"Could not start a new attempt.");setBusy(false);}};
 const toggleBookmark=async(id:string)=>{if(!studentId||bookmarkLock.current.has(id))return;bookmarkLock.current.add(id);const exists=bookmarked.includes(id);setBookmarked(old=>exists?old.filter(x=>x!==id):[...old,id]);try{const db=createSupabaseBrowserClient();const response=exists?await db.from("bookmarks").delete().eq("student_id",studentId).eq("question_id",id):await db.from("bookmarks").insert({student_id:studentId,question_id:id});if(response.error)throw response.error;}catch{setBookmarked(old=>exists?[...new Set([...old,id])]:old.filter(x=>x!==id));setNotice("Bookmark could not be saved. Please retry.");}finally{bookmarkLock.current.delete(id);}};
 const {items,segments,threshold,tracked}=useMemo(()=>{
  const qs=data?.questions||[],metadata=new Map((diagnostics?.metadata||[]).map(x=>[x.question_id,x])),ids=new Set(qs.map(q=>q.question_id));
  const valid=(diagnostics?.segments||[]).filter(s=>ids.has(s.question_id)&&Number.isFinite(Number(s.start_ms))&&Number.isFinite(Number(s.end_ms))&&Number(s.end_ms)>Number(s.start_ms)).map(s=>({...s,start_ms:Number(s.start_ms),end_ms:Number(s.end_ms)})).sort((a,b)=>a.start_ms-b.start_ms);
  const map=new Map<string,number>();for(const s of valid)map.set(s.question_id,(map.get(s.question_id)||0)+(s.end_ms-s.start_ms)/1000);
  const duration=finite(diagnostics?.duration_seconds);const limit=duration!==null&&duration>0&&qs.length?duration/qs.length:null;
  const built=qs.map((q,index):Item=>{const status=statusOf(q),seconds=map.get(q.question_id)??null,max=finite(q.marks),earned=finite(q.awarded_marks);return {q,index,meta:metadata.get(q.question_id),status,seconds,loss:status!=="ungraded"&&max!==null&&earned!==null?max-earned:null,speed:seconds!==null&&limit!==null&&(status==="correct"||status==="incorrect")?((seconds<=limit?"fast":"slow")+"-"+status) as Speed:null};});
  return {items:built,segments:valid,threshold:limit,tracked:sum([...map.values()])};
 },[data,diagnostics]);
 const groups=useMemo(()=>groupItems(items,groupBy),[items,groupBy]),units=useMemo(()=>groupItems(items,"unit"),[items]);
 const visible=useMemo(()=>{const allowed=scope?new Set(scope):null;const arr=items.filter(x=>(!allowed||allowed.has(x.q.question_id))&&(filter==="all"||x.status===filter||x.speed===filter));if(sort!=="number")arr.sort((a,b)=>a.seconds===null?b.seconds===null?a.index-b.index:1:b.seconds===null?-1:sort==="longest"?b.seconds-a.seconds:a.seconds-b.seconds);return arr;},[items,scope,filter,sort]);
 const current=visible.find(x=>x.q.question_id===selected)||visible[0];
 const currentIndex=current?visible.indexOf(current):-1;
 const openReview=(f:Filter="all",id?:string,group?:Group)=>{if(!data?.test.show_solutions)return;setScope(group?group.items.map(x=>x.q.question_id):null);setScopeLabel(group?.name||"");setFilter(f);setSort("number");setSelected(id||null);setView("solutions");};
 const pick=(id:string)=>{setSelected(id);paletteDialog.current?.close();};
 const openImage=(src:string,alt:string)=>{setImage({src,alt});setZoom(100);imageDialog.current?.showModal();};
 const renderAssets=(assets:any)=>Array.isArray(assets)&&assets.length>0?<div className="rs3-assets">{assets.map((asset:any,i:number)=>{const src=asset?.storage_path?assetUrls[asset.storage_path]:null;return src?<button type="button" key={i} onClick={()=>openImage(src,asset.alt_text||"Question image")} aria-label="Zoom question image"><img src={src} alt={asset.alt_text||"Question image"}/><ZoomIn size={20} aria-hidden="true"/></button>:null;})}</div>:null;
 if(loading)return <PracticeShell><main className="rs3" role="status"><Panel title="Preparing your result"><p className="rs3-muted">Loading performance and available diagnostic data…</p></Panel></main></PracticeShell>;
 if(!data)return <PracticeShell><main className="rs3"><Panel title="Result unavailable"><p className="rs3-error">{error||"No completed attempt found."}</p><div className="rs3-actions"><button className="rs3-btn" onClick={()=>void load()}>Retry</button><Link className="rs3-btn" href="/practice">Practice Centre</Link></div></Panel></main></PracticeShell>;
 const a=data.attempt,canReview=data.test.show_solutions,score=finite(a.score),maximum=finite(a.max_score),total=items.length,attempted=finite(a.questions_attempted)??(a.correct_count+a.incorrect_count),accuracy=attempted>0?finite(a.accuracy):null;
 const allLoss=score!==null&&maximum!==null?maximum-score:null;
 const perQuestionLoss=canReview&&items.length>0&&items.every(x=>x.loss!==null)?sum(items.map(x=>x.loss!)):null;
 const reconciled=perQuestionLoss!==null&&allLoss!==null&&Math.abs(perQuestionLoss-allLoss)<.05;
 const wrongLoss=reconciled?sum(items.filter(x=>x.status==="incorrect").map(x=>x.loss!)):null,skipLoss=reconciled?sum(items.filter(x=>x.status==="skipped").map(x=>x.loss!)):null;
 const otherLoss=reconciled?allLoss!-wrongLoss!-skipLoss!:null;
 const lossParts=wrongLoss!==null&&skipLoss!==null&&otherLoss!==null&&wrongLoss>=0&&skipLoss>=0&&otherLoss>=-.01?[{label:"Incorrect answers",v:wrongLoss,tone:"incorrect"},{label:"Skipped questions",v:skipLoss,tone:"skipped"},{label:"Other marks loss",v:Math.max(0,otherLoss),tone:"neutral"}].filter(x=>x.v>0):[];
 const lossTotal=sum(lossParts.map(x=>x.v));
 const elapsed=finite(diagnostics?.elapsed_seconds)??finite(a.time_taken_seconds),duration=finite(diagnostics?.duration_seconds),remaining=elapsed!==null&&duration!==null&&elapsed>=0&&elapsed<=duration?duration-elapsed:null,used=remaining!==null?pct(elapsed,duration):null;
 const hasTiming=segments.length>0&&tracked>0;
 const timedItems=items.filter(x=>x.seconds!==null),slowest=timedItems.slice().sort((x,y)=>y.seconds!-x.seconds!),visited=items.filter(x=>x.seconds!==null||hasResponse(x.q.response)).length,visitedSkipped=items.filter(x=>x.seconds!==null&&x.status==="skipped").length;
 const distribution=canReview?(["correct","incorrect","skipped","ungraded"] as const).map(k=>({label:statusLabel[k]+" questions",tone:k,v:sum(items.filter(x=>x.status===k&&x.seconds!==null).map(x=>x.seconds!))})).filter(x=>x.tone!=="ungraded"||x.v>0):[{label:"Recorded question time",tone:"blue",v:tracked}];
 const unallocated=elapsed!==null&&elapsed>=tracked?elapsed-tracked:null;
 const distTotal=unallocated!==null?tracked+unallocated:tracked;
 const lostTime=canReview?sum(items.filter(x=>(x.status==="incorrect"||x.status==="skipped")&&x.seconds!==null&&finite(x.q.awarded_marks)===0).map(x=>x.seconds!)):0;
 const topUnit=units.find(g=>g.key!=="__unclassified"&&g.loss!==null&&g.loss>0),slowWrong=items.filter(x=>x.speed==="slow-incorrect"),slowCorrect=items.filter(x=>x.speed==="slow-correct");
 const hasUnitMetadata=items.some(x=>x.meta?.unit),hasTopicMetadata=items.some(x=>x.meta?.topic),hasDifficultyMetadata=items.some(x=>x.meta?.difficulty);
 const history=(data.history||[]).slice().sort((x,y)=>x.attempt_number-y.attempt_number||Date.parse(x.submitted_at||"")-Date.parse(y.submitted_at||""));
 const previous=history.filter(h=>h.id!==a.id&&h.attempt_number<a.attempt_number).at(-1);
 const comparable=previous&&score!==null&&maximum!==null&&maximum>0&&finite(previous.score)!==null&&finite(previous.max_score)===maximum;
 const scoreChange=comparable?score!-Number(previous!.score):null;
 const palette=()=> <><div className="rs3-chart-legend">{(["correct","incorrect","skipped","ungraded"] as const).map(s=><span key={s} data-tone={s}><i/>{statusLabel[s]}</span>)}</div><div className="rs3-palette-grid">{items.map(x=><button key={x.q.question_id} type="button" data-tone={x.status} disabled={!visible.some(v=>v.q.question_id===x.q.question_id)} aria-current={current?.q.question_id===x.q.question_id} aria-label={"Question "+x.q.position+", "+statusLabel[x.status]} onClick={()=>pick(x.q.question_id)}>{x.q.position}</button>)}</div></>;
 const groupTable=(gs:Group[],time=false)=><div className="rs3-table-wrap"><table className="rs3-table"><thead><tr><th>{time?"Unit":groupBy==="unit"?"Unit":groupBy==="topic"?"Topic":groupBy==="type"?"Question type":"Difficulty"}</th>{time?<><th>Tracked time</th><th>Avg. / timed Q</th><th>Accuracy</th><th>Marks / tracked min</th></>:<><th>Correct / Total</th><th>Accuracy</th><th>Marks lost</th></>}<th>Action</th></tr></thead><tbody>{gs.map(g=><tr key={g.key}><td><b>{g.name}</b><small>{time?g.timed+"/"+g.items.length+" timed":g.incorrect+" wrong · "+g.skipped+" skipped"+(g.ungraded?" · "+g.ungraded+" ungraded":"")}</small></td>{time?<><td>{clock(g.seconds)}</td><td>{clock(g.seconds!==null&&g.timed?g.seconds/g.timed:null)}</td><td>{ptext(g.accuracy)}</td><td>{fmt(g.seconds!==null&&g.seconds>0&&g.timedMarks!==null?g.timedMarks/(g.seconds/60):null)}</td></>:<><td>{g.correct}/{g.items.length}</td><td>{ptext(g.accuracy)}</td><td>{fmt(g.loss)}</td></>}<td><button className="rs3-btn tone" type="button" disabled={!canReview} onClick={()=>openReview("all",undefined,g)}>Review <ChevronRight size={14}/></button></td></tr>)}</tbody></table></div>;
 const groupBars=(gs:Group[],time=false)=>{
  const values=gs.map(g=>time?(g.seconds!==null&&g.seconds>0&&g.timedMarks!==null?g.timedMarks/(g.seconds/60):null):g.accuracy);
  const scale=time?Math.max(1,...values.map(v=>v??0)):100;
  return <div className="rs3-group-bars">{gs.map((g,i)=>{const v=values[i],tone=time?"blue":v===null?"neutral":v>=80?"correct":v>=60?"skipped":"incorrect";return <button type="button" key={g.key} className="rs3-group-bar" disabled={!canReview} onClick={()=>openReview("all",undefined,g)} aria-label={"Review "+g.name+", "+(time?fmt(v)+" marks per recorded minute":ptext(v)+" accuracy")}><div><b>{g.name}</b><strong>{time?fmt(v):ptext(v)}</strong><ChevronRight size={15}/></div><Bar value={v===null?null:v/scale*100} tone={tone} label={time?fmt(v)+" marks per recorded minute":ptext(v)+" accuracy"}/></button>})}</div>
 };
 return <PracticeShell><main className="rs3" ref={mainRef}>
  <div className="rs3-heading"><Link className="rs3-back rs3-back-icon" href="/practice" aria-label="Back to Practice Centre" title="Practice Centre"><ArrowLeft size={18}/></Link><div className="rs3-heading-copy"><h1>{displayTitle(data.test.title||"")}</h1><p>{total?total+" questions · ":""}Attempt {String(a.attempt_number).padStart(2,"0")}{dateOf(a.submitted_at)?" · "+dateOf(a.submitted_at):""}</p></div><span className="rs3-completed"><Check size={15}/> Completed</span></div>
  <div className="rs3-tabs" role="group" aria-label="Result sections">{([{id:"performance",label:"Performance",Icon:Activity},{id:"time",label:"Time Analysis",Icon:Clock3},{id:"solutions",label:"Solutions",Icon:BookOpen}] as const).map(t=><button key={t.id} type="button" aria-pressed={tab===t.id} onClick={()=>setView(t.id)}><t.Icon size={18} aria-hidden="true"/>{t.label}{t.id==="solutions"&&total>0?" ("+total+")":""}</button>)}</div>
  {(notice||error)&&<p className="rs3-error" role="alert">{notice||error}</p>}
  {tab==="performance"&&<div className="rs3-stack">
   <section className="rs3-hero rs3-summary-hero">
    <div className="rs3-summary-cell rs3-hero-score"><small>Your score</small><div><strong>{fmt(score,2)}</strong><span>/ {fmt(maximum,2)}</span></div><div className="rs3-summary-progress"><Bar value={pct(score,maximum)} label={ptext(pct(score,maximum))+" of maximum score"}/><small>{ptext(pct(score,maximum))}</small></div></div>
    <div className="rs3-summary-cell"><small>Accuracy</small><strong>{ptext(accuracy)}</strong><Bar value={accuracy} label={ptext(accuracy)+" accuracy"}/></div>
    <div className="rs3-summary-cell"><small>Attempt rate</small><strong>{ptext(pct(attempted,total))}</strong><div className="rs3-summary-progress"><Bar value={pct(attempted,total)} label={fmt(attempted)+" of "+total+" attempted"}/><small>{fmt(attempted)}/{total}</small></div></div>
    <div className="rs3-summary-cell"><small>Time taken</small><strong>{clock(elapsed)}</strong>{used!==null?<div className="rs3-summary-progress"><Bar value={used} label={ptext(used)+" of allotted time"}/><small>{ptext(used)}</small></div>:<small>{duration!==null?"of "+clock(duration):"Recorded test time"}</small>}</div>
   </section>
   <div className="rs3-metrics"><Metric value={fmt(a.correct_count)} label="Correct" tone="correct" Icon={CheckCircle2}/><Metric value={fmt(a.incorrect_count)} label="Incorrect" tone="incorrect" Icon={XCircle}/><Metric value={fmt(a.unanswered_count)} label="Skipped" tone="skipped" Icon={MinusCircle}/><Metric value={fmt(allLoss,2)} label="Marks lost" tone="purple" Icon={Target}/></div>
   <div className="rs3-grid rs3-even rs3-compact-pair">
    <Panel title="Marks lost">
     <div className="rs3-head-number"><strong>{fmt(allLoss,2)}</strong><small>marks · {ptext(pct(allLoss,maximum))} of maximum</small></div>
     {lossParts.length?<Stacked parts={lossParts} total={lossTotal} label="Marks loss breakdown" format={v=>fmt(v,2)+" marks"}/>:<Empty>{allLoss===0?"No marks lost.":canReview?"Loss breakdown unavailable.":"Question-level grading is restricted."}</Empty>}
     {canReview&&<div className="rs3-actions rs3-card-actions"><button className="rs3-btn tone" data-tone="incorrect" disabled={!a.incorrect_count} onClick={()=>openReview("incorrect")}>Review mistakes</button><button className="rs3-btn tone" data-tone="skipped" disabled={!a.unanswered_count} onClick={()=>openReview("skipped")}>Review skipped</button></div>}
     <Detail label="How marks loss is calculated"><small>Maximum marks minus score, including any negative marking. Breakdown is shown only when the recorded question marks reconcile with the score.</small></Detail>
    </Panel>
    <Panel title="Attempt history">
     {history.length?<>{history.length===1?<div className="rs3-single-history"><div className="rs3-head-number"><strong>{fmt(history[0].score,2)} / {fmt(history[0].max_score,2)}</strong><small>First completed attempt</small></div><Bar value={pct(finite(history[0].score),finite(history[0].max_score))} label="Score as share of maximum"/><div className="rs3-coverage-stats"><div><strong>{history[0].correct_count+history[0].incorrect_count>0?ptext(history[0].accuracy):"—"}</strong><small>Accuracy</small></div><div><strong>{clock(history[0].time_taken_seconds)}</strong><small>Time taken</small></div></div></div>:<><div className="rs3-history-chart" role="group" aria-label="Recent attempt scores, scaled to maximum marks">{history.slice(-8).map(h=>{const percent=pct(finite(h.score),finite(h.max_score));return <div key={h.id} className="rs3-history-col" data-current={h.id===a.id} title={fmt(h.score,2)+" / "+fmt(h.max_score,2)+" marks"}><b>{fmt(h.score,2)}</b><div className="rs3-history-track"><i style={{height:Math.max(0,Math.min(100,percent??0))+"%"}}/></div><small>#{h.attempt_number}{h.id===a.id?" · Current":""}</small></div>})}</div><small>{scoreChange!==null?(scoreChange>0?"+":"")+fmt(scoreChange,2)+" marks vs previous · ":""}Bars show share of maximum marks; question sets may differ.</small></>}<Detail label="All attempt details"><div className="rs3-table-wrap"><table className="rs3-table"><thead><tr><th>Attempt</th><th>Score</th><th>Accuracy</th><th>Time</th><th>Submitted</th></tr></thead><tbody>{history.map(h=><tr key={h.id}><td>#{h.attempt_number}{h.id===a.id?" · Current":""}</td><td>{fmt(h.score,2)} / {fmt(h.max_score,2)}</td><td>{h.correct_count+h.incorrect_count>0?ptext(h.accuracy):"—"}</td><td>{clock(h.time_taken_seconds)}</td><td>{dateOf(h.submitted_at)||"—"}</td></tr>)}</tbody></table></div></Detail></>:<Empty>No completed attempt history.</Empty>}
    </Panel>
   </div>
   <div className="rs3-grid rs3-even rs3-detail-pair">
    <Panel title="Performance breakdown">
     {!canReview?<Empty>Available when solutions are released.</Empty>:<><label className="rs3-group-select"><span>Group by</span><select className="rs3-select" value={groupBy} onChange={e=>setGroupBy(e.target.value as typeof groupBy)}><option value="unit">Unit</option><option value="topic">Topic</option><option value="difficulty">Difficulty</option><option value="type">Question type</option></select></label>{(groupBy==="unit"&&!hasUnitMetadata||groupBy==="topic"&&!hasTopicMetadata||groupBy==="difficulty"&&!hasDifficultyMetadata)?<Empty>No classification available. Try question type.</Empty>:<>{groupBars(groups)}<Detail label="Detailed accuracy and marks lost">{groupTable(groups)}<small>Accuracy uses graded attempted questions.</small></Detail></>}</>}
    </Panel>
    <Panel title="Improvement priorities">
     {topUnit&&<div className="rs3-row"><span className="rs3-icon" data-tone="incorrect"><Target size={19}/></span><div><b>{topUnit.name}</b><small>{fmt(topUnit.loss,2)} marks lost · {ptext(topUnit.accuracy)} accuracy · {topUnit.skipped} skipped</small></div><button className="rs3-btn" onClick={()=>openReview("all",undefined,topUnit)} aria-label="Review highest marks loss unit"><ChevronRight size={17}/></button></div>}
     {a.incorrect_count>0&&<div className="rs3-row"><span className="rs3-icon" data-tone="incorrect"><XCircle size={19}/></span><div><b>Review mistakes</b><small>{a.incorrect_count} incorrect responses</small></div><button className="rs3-btn" disabled={!canReview} onClick={()=>openReview("incorrect")}>Review</button></div>}
     {a.unanswered_count>0&&<div className="rs3-row"><span className="rs3-icon" data-tone="skipped"><MinusCircle size={19}/></span><div><b>Review skipped questions</b><small>{a.unanswered_count} questions</small></div><button className="rs3-btn" disabled={!canReview} onClick={()=>openReview("skipped")}>Review</button></div>}
     {!a.incorrect_count&&!a.unanswered_count&&<Empty>No incorrect or skipped responses recorded.</Empty>}
     <Link className="rs3-btn rs3-card-actions" href="/practice/build-test">Build targeted practice <ArrowRight size={15}/></Link>
    </Panel>
   </div>
   <Panel title="Time management">
    <div className="rs3-row rs3-inline-insight"><span className="rs3-icon" data-tone="blue"><Clock3 size={19}/></span><div><b>{hasTiming?(canReview&&lostTime>0?clock(lostTime)+" spent on zero-mark questions":clock(tracked)+" recorded question time"):"Question timing not recorded"}</b>{canReview&&hasTiming&&slowWrong.length>0&&<small>{slowWrong.length} slow &amp; incorrect responses</small>}</div><button className="rs3-btn" onClick={()=>setView("time")}>Time analysis <ArrowRight size={15}/></button></div>
   </Panel>
   <div className="rs3-actions"><Link className="rs3-btn" href="/dashboard">Dashboard</Link>{data.test.mode==="practice"&&<button className="rs3-btn" disabled={busy} onClick={()=>void reattempt()}><RefreshCw size={16}/>{busy?"Preparing…":"Reattempt test"}</button>}<button className="rs3-btn primary" onClick={()=>openReview("all")} disabled={!canReview}>View solutions <ArrowRight size={16}/></button></div>
  </div>}
  {tab==="time"&&<div className="rs3-stack">
   <section className="rs3-hero rs3-time-hero"><h2>Time utilisation</h2><div className="rs3-time-stats">{[{label:"Allotted time",v:clock(duration)},{label:"Time taken",v:clock(elapsed)},{label:"Time remaining",v:clock(remaining)},{label:"Time utilised",v:ptext(used)}].map(x=><div key={x.label}><strong>{x.v}</strong><small>{x.label}</small></div>)}</div>{used!==null&&<div className="rs3-bar" role="img" aria-label={fmt(used)+" percent time utilised"}><span style={{width:Math.max(0,Math.min(100,used))+"%"}}/></div>}</section>
   {!hasTiming?<Panel title="Question timing unavailable"><Empty>No recorded timing for this attempt. Older attempts are not estimated.</Empty></Panel>:<>
   <div className="rs3-grid rs3-even rs3-compact-pair">
    <Panel title="Time distribution">
     <Stacked parts={[...distribution,...(unallocated!==null?[{label:"Unallocated",tone:"neutral",v:unallocated}]:[])]} total={distTotal} label="Time distribution" format={clock}/>
     <div className="rs3-head-number"><strong>{clock(timedItems.length?tracked/timedItems.length:null)}</strong><small>Average per timed question</small></div>
     <Detail label="About recorded time"><small>Recorded foreground visits only. Unallocated time may include background tabs, gaps or unsaved telemetry.</small></Detail>
    </Panel>
    <Panel title="Question coverage">
     <div className="rs3-head-number"><strong>{visited} / {total}</strong><small>Visited or answered</small></div><Stacked parts={[{label:"Answered",v:Math.max(0,visited-visitedSkipped),tone:"blue"},{label:"Visited but skipped",v:visitedSkipped,tone:"skipped"},{label:"No recorded visit",v:Math.max(0,total-visited),tone:"neutral"}]} total={total} label="Question coverage" format={v=>fmt(v,0)}/><div className="rs3-coverage-recorded"><span>Timing captured</span><b>{timedItems.length} / {total}</b><Bar value={pct(timedItems.length,total)} label={timedItems.length+" questions with recorded time"}/></div><Detail label="Coverage definition"><small>No recorded visit is not proof of never visiting if timing was incomplete.</small></Detail>
    </Panel>
   </div>
   <div className="rs3-grid rs3-even rs3-detail-pair">
    <Panel title="Speed vs Accuracy">
     {canReview&&threshold!==null?<><div className="rs3-speed-grid">{speeds.map(s=>{const n=items.filter(x=>x.speed===s.id).length;return <button type="button" className="rs3-speed" key={s.id} data-tone={s.tone} disabled={!n} onClick={()=>openReview(s.id)}><div><strong>{n}</strong><ChevronRight size={18}/></div><span>{s.label}</span></button>})}</div><small className="rs3-threshold">Fast ≤ {clock(threshold)} · Slow &gt; {clock(threshold)}</small><Detail label="How speed is classified"><small>Allotted time ÷ question count. Only timed, graded responses are classified. Question difficulty can affect speed. Select any category to review those exact questions.</small></Detail></>:<Empty>Requires allowed question grading and a known test duration.</Empty>}
    </Panel>
    <Panel title="Most time-consuming questions">
     <div className="rs3-rows">{slowest.slice(0,allSlow?slowest.length:5).map(x=><div className="rs3-row" key={x.q.question_id}><span className="rs3-icon">Q{x.q.position}</span><div className="rs3-slow-copy"><small>{x.meta?.unit||nice(x.q.question_type)||"Question"}{canReview?" · "+statusLabel[x.status]:""}</small><Bar value={pct(x.seconds,slowest[0]?.seconds??null)} tone={canReview?x.status:"blue"} label={clock(x.seconds)+" recorded time"}/></div><strong>{clock(x.seconds)}</strong><button className="rs3-btn" disabled={!canReview} aria-label={"Review question "+x.q.position} onClick={()=>openReview("all",x.q.question_id)}><ChevronRight size={17}/></button></div>)}</div>{slowest.length>5&&<button className="rs3-btn" onClick={()=>setAllSlow(v=>!v)}>{allSlow?"Show top 5":"View all "+slowest.length}</button>}
    </Panel>
   </div>
   <div className="rs3-grid rs3-even rs3-detail-pair">
   <Panel title="Unit-wise time efficiency" subtitle="Marks per recorded minute">
    {canReview&&hasUnitMetadata?<>{groupBars(units,true)}<Detail label="Detailed unit timing">{groupTable(units,true)}<small>Marks per minute uses marks from timed questions and recorded time only.</small></Detail></>:<Empty>Requires unit classification and released grading.</Empty>}
   </Panel>
   <Panel title="Question timing chart">
    <div className="rs3-chart-controls"><div className="rs3-filter-row"><button aria-pressed={chartMode==="questions"} onClick={()=>setChartMode("questions")}>By question</button><button aria-pressed={chartMode==="timeline"} onClick={()=>setChartMode("timeline")}>Timeline</button></div></div>
    <div className="rs3-chart">
     {chartMode==="questions"?(()=>{
      const w=Math.max(340,items.length*11+60),h=176,max=Math.max(1,...timedItems.map(x=>x.seconds!),threshold??0),y=(s:number)=>145-s/max*125;
      return <svg viewBox={"0 0 "+w+" "+h} width={w} role="img" aria-label="Recorded time per question"><g stroke="#dbe0ee">{[0,.25,.5,.75,1].map(n=><line key={n} x1="43" x2={w-10} y1={y(max*n)} y2={y(max*n)}/>)}</g>{[0,.5,1].map(n=><text key={n} x="39" y={y(max*n)+4} fontSize="10" textAnchor="end" fill="#526079">{Math.round(max*n)}s</text>)}{items.map((x,i)=>{const dx=(w-57)/Math.max(1,total),height=x.seconds===null?0:Math.max(1,145-y(x.seconds));return <g key={x.q.question_id}>{x.seconds!==null&&<rect x={45+i*dx} y={145-height} width={Math.max(3,dx-4)} height={height} rx="2" fill={canReview?colors[x.status]:"#6478ed"}><title>{"Q"+x.q.position+": "+clock(x.seconds)}</title></rect>}{(total<=12||i===0||i%Math.max(5,Math.ceil(total/12))===0||i===total-1)&&<text x={45+i*dx+dx/2} y="163" textAnchor="middle" fontSize="10" fill="#526079">{x.q.position}</text>}</g>})}{threshold!==null&&<line x1="43" x2={w-10} y1={y(threshold)} y2={y(threshold)} stroke="#3538cd" strokeDasharray="5 4"/>}</svg>;
     })():(()=>{const w=420,max=Math.max(elapsed??0,...segments.map(s=>s.end_ms/1000),1),byId=new Map(items.map(x=>[x.q.question_id,x]));return <svg width={w} viewBox="0 0 420 90" role="img" aria-label="Chronological recorded question visits"><rect x="15" y="20" width="390" height="26" rx="6" fill="#e9edf5"/>{segments.map((s,i)=><rect key={i} x={15+s.start_ms/1000/max*390} y="20" width={Math.max(.3,(s.end_ms-s.start_ms)/1000/max*390)} height="26" fill={canReview?colors[byId.get(s.question_id)?.status||"ungraded"]:"#6478ed"}><title>{"Q"+byId.get(s.question_id)?.q.position+" · "+clock((s.end_ms-s.start_ms)/1000)}</title></rect>)}{[0,.25,.5,.75,1].map(n=><text key={n} x={15+390*n} y="67" textAnchor={n===0?"start":n===1?"end":"middle"} fontSize="12" fill="#526079">{clock(max*n)}</text>)}</svg>})()}
    </div>{canReview&&<div className="rs3-chart-legend">{(["correct","incorrect","skipped","ungraded"] as const).map(s=><span data-tone={s} key={s}><i/>{statusLabel[s]}</span>)}</div>}
   </Panel>
   </div>
   <Panel title="Your time improvement plan">
    {canReview&&slowWrong.length>0&&<div className="rs3-row"><span className="rs3-icon" data-tone="incorrect"><Target size={18}/></span><div><b>Review slow & incorrect responses</b><small>{slowWrong.length} slow & incorrect responses.</small></div><button className="rs3-btn" onClick={()=>openReview("slow-incorrect")}>Review</button></div>}
    {canReview&&slowCorrect.length>0&&<div className="rs3-row"><span className="rs3-icon" data-tone="blue"><Clock3 size={18}/></span><div><b>Improve solving speed</b><small>{slowCorrect.length} slow & correct responses.</small></div><button className="rs3-btn" onClick={()=>openReview("slow-correct")}>Review</button></div>}
    {total>visited&&<div className="rs3-finding"><strong>Check your question coverage</strong><p>{total-visited} questions have no recorded visit or saved answer.</p></div>}
    <Detail label="About these recommendations"><small>Timing is a strategy indicator, not a diagnosis of ability or carelessness. Missing timings are not zero.</small></Detail>
   </Panel></>}
  </div>}
  {tab==="solutions"&&<div className="rs3-stack">
   {!canReview?<Panel title="Solutions not available"><Empty>Question solutions are restricted or have not been released for this test.</Empty></Panel>:<>
    <div className="rs3-filter-row">{(["all","correct","incorrect","skipped",...(items.some(x=>x.status==="ungraded")?["ungraded"]:[])] as Filter[]).map(k=><button key={k} aria-pressed={filter===k} onClick={()=>{setFilter(k);setSelected(null);}}>{k==="all"?"All":statusLabel[k as Status]} {items.filter(x=>(!scope||scope.includes(x.q.question_id))&&(k==="all"||x.status===k)).length}</button>)}{hasTiming&&<select className="rs3-select" aria-label="Time filter" value={speeds.some(s=>s.id===filter)?filter:"all"} onChange={e=>{setFilter(e.target.value as Filter);setSelected(null)}}><option value="all">Time categories</option>{speeds.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select>}<select className="rs3-select" aria-label="Sort questions" value={sort} onChange={e=>setSort(e.target.value as Sort)}><option value="number">Question order</option>{hasTiming&&<><option value="longest">Most time spent</option><option value="shortest">Least time spent</option></>}</select></div>
    {scope&&<div className="rs3-row"><div><b>{scopeLabel}</b><small>{visible.length} matching questions</small></div><button className="rs3-btn" onClick={()=>{setScope(null);setScopeLabel("");setSelected(null)}}>Clear unit filter <X size={15}/></button></div>}
    {current?(()=>{const q=current.q,opts=Array.isArray(q.options)?q.options:[],answer=answerOf(q.answer_key),chosenIds=Array.isArray(q.response)?q.response.map(String):[String(q.response)],keyIds=Array.isArray(answer)?answer.map(String):[String(answer)],explanation=textOf(q.explanation),hasKey=hasResponse(answer);return <div className="rs3-solution-grid">
      <section className="rs3-panel rs3-question" style={{"--question-size":fontSize+"px"} as CSSProperties}>
       <div className="rs3-qhead"><div><b>Question {q.position} of {total}</b><span data-tone={current.status} className="rs3-status">{statusLabel[current.status]}</span><small>{fmt(q.awarded_marks,2)} / {fmt(q.marks,2)} marks</small></div><div className="rs3-qtools"><button className="rs3-btn" aria-label="Change question text size" onClick={()=>setFontSize(v=>v===16?18:v===18?20:16)}>Aa {fontSize}</button>{q.bank_question_id&&<button className="rs3-btn" aria-pressed={bookmarked.includes(q.bank_question_id)} onClick={()=>void toggleBookmark(q.bank_question_id!)}><Bookmark size={17} fill={bookmarked.includes(q.bank_question_id)?"currentColor":"none"}/>{bookmarked.includes(q.bank_question_id)?"Saved":"Save"}</button>}</div></div>
       <div className="rs3-timing-strip"><span><Clock3 size={16}/> <b>{current.seconds===null?"Time not recorded":clock(current.seconds)+" spent"}</b></span>{current.meta?.unit&&<small>{current.meta.unit}</small>}</div>
       {q.stimulus&&(textOf(q.stimulus)||q.stimulus?.assets?.length>0)&&<div className="rs3-stimulus">{textOf(q.stimulus)}{renderAssets(q.stimulus?.assets)}</div>}
       <h2 className="rs3-stem">{textOf(q.prompt)||"Question text unavailable"}</h2>{renderAssets(q.prompt?.assets)}
       {opts.length>0&&<div className="rs3-options">{opts.map((o,i)=>{const id=optionId(o,i),chosen=hasResponse(q.response)&&chosenIds.includes(id),key=hasKey&&keyIds.includes(id),tone=key?"correct":chosen&&hasKey?"incorrect":undefined;return <div className="rs3-option" data-tone={tone} key={i}><span className="rs3-option-letter">{String.fromCharCode(65+i)}</span><div className="rs3-option-copy">{optionText(o)}{renderAssets(o.assets)}{(chosen||key)&&<span className="rs3-status" data-tone={tone||"neutral"}>{chosen&&key?"Your answer · Correct answer":key?"Correct answer":"Your answer"}</span>}</div></div>})}</div>}
       {opts.length===0?<div className="rs3-answer-summary"><div><b>Your answer:</b> {displayAnswer(q.response,opts)}</div><div><b>Correct answer:</b> {hasKey?displayAnswer(answer,opts):"Not available"}</div></div>:<Detail label="Answer summary"><div className="rs3-answer-summary"><div><b>Your answer:</b> {displayAnswer(q.response,opts)}</div><div><b>Correct answer:</b> {hasKey?displayAnswer(answer,opts):"Not available"}</div></div></Detail>}
       {(explanation||q.explanation?.assets?.length>0)?<div className="rs3-explanation"><h3>Explanation</h3><p>{explanation}</p>{renderAssets(q.explanation?.assets)}</div>:<Empty>No explanation is available for this question.</Empty>}
       <div className="rs3-qfooter"><button className="rs3-btn" disabled={currentIndex<=0} onClick={()=>pick(visible[currentIndex-1].q.question_id)}><ArrowLeft size={16}/> Previous</button><button className="rs3-btn rs3-palette-open" onClick={()=>paletteDialog.current?.showModal()} aria-label="Open question navigator"><Grid3X3 size={16}/> {currentIndex+1}/{visible.length}</button><button className="rs3-btn primary" disabled={currentIndex>=visible.length-1} onClick={()=>pick(visible[currentIndex+1].q.question_id)}>Next <ArrowRight size={16}/></button></div>
      </section>
      <aside className="rs3-panel rs3-palette"><h2>Question navigator</h2><small>{currentIndex+1} of {visible.length} matching questions</small>{palette()}</aside>
     </div>})():<Panel title="No matching questions"><Empty>Choose another filter to review questions.</Empty><button className="rs3-btn" onClick={()=>{setFilter("all");setScope(null);setScopeLabel("");setSelected(null)}}>Show all questions</button></Panel>}
   </>}
  </div>}
  <dialog className="rs3-dialog" ref={paletteDialog} aria-label="Question navigator"><div className="rs3-dialog-head"><h2>Question navigator</h2><button className="rs3-btn" onClick={()=>paletteDialog.current?.close()} aria-label="Close navigator"><X size={20}/></button></div>{palette()}</dialog>
  <dialog className="rs3-dialog" ref={imageDialog} aria-label="Question image preview" onClose={()=>setImage(null)}><div className="rs3-dialog-head"><h2>Question image</h2><button className="rs3-btn" onClick={()=>imageDialog.current?.close()} aria-label="Close image"><X size={20}/></button></div><label>Zoom {zoom}% <input type="range" min={100} max={300} step={25} value={zoom} onChange={e=>setZoom(Number(e.target.value))}/></label>{image&&<div className="rs3-image-scroll"><img src={image.src} alt={image.alt} style={{width:zoom+"%"}}/></div>}</dialog>
 </main></PracticeShell>;
}
