"use client";
import MatchingQuestionText from "@/components/ui/MatchingQuestionText";
import CorrectedQuestionPanel,{correctionAssets,type CorrectedQuestion} from "@/components/ui/CorrectedQuestionPanel";
import {parseInlineStimulusTable} from "@/lib/questions/matching-json";

import Link from "next/link";
import {useCallback,useEffect,useMemo,useRef,useState,type CSSProperties} from "react";
import {useRouter} from "next/navigation";
import {Activity,AlertCircle,ArrowLeft,ArrowRight,Bookmark,BookOpen,Check,CheckCircle2,ChevronDown,ChevronRight,Clock3,History,ListChecks,Grid3X3,RefreshCw,Target,X,XCircle,ZoomIn,ZoomOut,SlidersHorizontal,Trophy} from "lucide-react";
import {LiveRankings} from "@/app/live-test/leaderboard/LeaderboardClient";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import PracticeShell from "../PracticeShell";
import {useBookmarkFeedback} from "@/components/ui/BookmarkFeedback";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import "./result.css";
import {useExpandMotion} from "@/components/ui/useExpandMotion";
import {useChartMotion} from "@/components/ui/useChartMotion";
import AchievementCelebration from "@/components/ui/AchievementCelebration";
import QuestionReportButton from "@/components/question-report/QuestionReportButton";

type Attempt={id:string;test_id:string;attempt_number:number;score:number|null;max_score:number|null;accuracy:number|null;correct_count:number;incorrect_count:number;unanswered_count:number;questions_attempted?:number;time_taken_seconds:number|null;submitted_at:string|null};
type Q={corrected_question?:CorrectedQuestion|null;question_id:string;bank_question_id?:string;position:number;question_type:string;prompt:any;stimulus:any;options:any[];explanation:any;response:any;is_correct:boolean|null;awarded_marks:number|null;marks:number|null;negative_marks:number|null;answer_key:any;evaluation_status?:string|null};
type ResultData={attempt:Attempt;test:{id:string;exam_id?:string;duration_seconds?:number|null;title:string;mode:string;show_solutions:boolean;source_live_test_id:string|null};questions:Q[];history:Attempt[]};
type Meta={question_id:string;bank_question_id?:string;unit_id?:string|null;unit?:string|null;topic_id?:string|null;topic?:string|null;paper?:string|null;paper_id?:string|null;exam_id?:string|null;section?:string|null;benchmark_seconds?:number|null;difficulty?:string|null};
type Segment={question_id:string;start_ms:number;end_ms:number};
type Diagnostics={duration_seconds:number|null;elapsed_seconds:number|null;metadata:Meta[];segments:Segment[]};
type Status="correct"|"incorrect"|"skipped"|"ungraded";
type Speed="fast-correct"|"slow-correct"|"fast-incorrect"|"slow-incorrect";
type Filter="all"|Status|Speed;
type Tab="performance"|"time"|"solutions"|"leaderboard";
type Sort="number"|"longest"|"shortest";
type Item={q:Q;index:number;meta?:Meta;status:Status;seconds:number|null;loss:number|null;speed:Speed|null};
const reviewPaperKey=(x:Item)=>x.meta?.paper_id?"id:"+x.meta.paper_id:x.meta?.paper?"name:"+x.meta.paper:"__unclassified_paper";
const reviewUnitKey=(x:Item)=>String(x.meta?.unit_id||(x.meta?.unit?[x.meta.paper||"",x.meta.unit].join(" · "):"__unclassified"));
function reviewChoices(rows:Item[],kind:"paper"|"unit",showPaper=false){
 const map=new Map<string,{id:string;label:string;count:number}>();
 for(const x of rows){
  const id=kind==="paper"?reviewPaperKey(x):reviewUnitKey(x);
  const label=kind==="paper"?(x.meta?.paper||"Unclassified paper"):(x.meta?.unit?(showPaper&&x.meta.paper?x.meta.paper+" · ":"")+x.meta.unit:"Unclassified unit");
  const previous=map.get(id);if(previous){previous.count++;if(previous.label.startsWith("Unclassified")&&!label.startsWith("Unclassified"))previous.label=label}else map.set(id,{id,label,count:1});
 }
 return Array.from(map.values()).sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true}));
}
const reviewMatches=(x:Item,paper:string,unit:string)=>(!paper||reviewPaperKey(x)===paper)&&(!unit||reviewUnitKey(x)===unit);
const finite=(v:unknown):number|null=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?null:Number(v);
const fmt=(v:unknown,d=1)=>{const n=finite(v);return n===null?"—":new Intl.NumberFormat("en-IN",{maximumFractionDigits:d}).format(n)};
const pct=(a:number|null,b:number|null)=>a!==null&&b!==null&&b>0?a/b*100:null;
const ptext=(n:unknown)=>finite(n)===null?"—":fmt(n)+"%";
const clock=(v:unknown)=>{const n=finite(v);if(n===null||n<0)return "—";const s=Math.round(n),h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=s%60;return h?h+"h "+m+"m":m?m+"m "+String(r).padStart(2,"0")+"s":r+"s"};
const hasResponse=(v:any):boolean=>v!==null&&v!==undefined&&(typeof v==="string"?v.trim().length>0:Array.isArray(v)?v.length>0:typeof v==="object"?Object.keys(v).length>0:true);
const statusOf=(q:Q):Status=>q.evaluation_status==="dropped_award_all"?"ungraded":!hasResponse(q.response)?"skipped":q.is_correct===true?"correct":q.is_correct===false?"incorrect":"ungraded";
const statusLabel:Record<Status,string>={correct:"Correct",incorrect:"Incorrect",skipped:"Skipped",ungraded:"Ungraded"};
const colors:Record<Status,string>={correct:"#16a34a",incorrect:"#dc2626",skipped:"#eab308",ungraded:"#94a3b8"};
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
  const key=by==="unit"?m?.unit_id||(m?.unit?[m.paper||"",m.unit].join(" · "):undefined):by==="topic"?m?.topic_id||m?.topic:label;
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
type MobileCard={id:string;title:string;summary:string;Icon:typeof Target;tone:string;open:boolean;toggle:()=>void};
function MobileCardToggle({card,extra}:{card:MobileCard;extra?:React.ReactNode}){return <button type="button" className="rs3-mobile-toggle" aria-expanded={card.open} onClick={card.toggle}><span className="rs3-mobile-toggle-icon" data-tone={card.tone}><card.Icon size={19} aria-hidden="true"/></span><span className="rs3-mobile-toggle-copy"><strong>{card.title}</strong><small>{card.summary}</small></span>{extra}<ChevronDown size={18} aria-hidden="true"/></button>}
function MobileCardClose({card}:{card:MobileCard}){return <button className="rs3-mobile-close" type="button" onClick={card.toggle} aria-label={"Close "+card.title}>Close <ChevronDown size={15} style={{transform:"rotate(180deg)"}} aria-hidden="true"/></button>}
function Panel({title,subtitle,children,mobile}:{title:string;subtitle?:string;children:React.ReactNode;mobile?:MobileCard}){return <section className="rs3-panel" data-mobile-card={mobile?.id} data-mobile-open={mobile?.open}>{mobile&&<MobileCardToggle card={mobile}/>}<div className="rs3-panel-head"><div><h2>{title}</h2>{subtitle&&<small>{subtitle}</small>}</div></div>{children}{mobile&&<MobileCardClose card={mobile}/>}</section>}
function Bar({value,tone="blue",label}:{value:number|null;tone?:string;label:string}){return <div className="rs3-bar rs3-visual-bar" data-tone={tone} role="img" aria-label={label}><span style={{width:Math.max(0,Math.min(100,value??0))+"%"}}/></div>}
function Stacked({parts,total,label,format}:{parts:{label:string;tone:string;v:number}[];total:number;label:string;format:(v:number)=>string}){return <div className="rs3-stacked"><div className="rs3-bar rs3-stacked-bar" role="img" aria-label={label+": "+parts.map(p=>p.label+" "+format(p.v)).join(", ")}>{parts.filter(p=>p.v>0&&total>0).map(p=><span key={p.label} data-tone={p.tone} style={{width:Math.min(100,p.v/total*100)+"%"}}/>)}</div><div className="rs3-stacked-legend">{parts.map(p=><div key={p.label} data-tone={p.tone}><small><i/>{p.label}</small><strong>{format(p.v)}</strong></div>)}</div></div>}
function Detail({label,children}:{label:string;children:React.ReactNode}){return <details className="rs3-detail"><summary>{label}<ChevronRight size={16}/></summary><div>{children}</div></details>}
function Empty({children}:{children:React.ReactNode}){return <p className="rs3-empty">{children}</p>}
function Metric({value,label,tone,Icon,onSelect,selected}:{value:React.ReactNode;label:string;tone:string;Icon:typeof CheckCircle2;onSelect?:()=>void;selected?:boolean}){
 const content=<><span className="rs3-icon" data-tone={tone}><Icon size={20} aria-hidden="true"/></span><div><strong>{value}</strong><small>{label}</small></div></>;
 return onSelect?<button type="button" className="rs3-metric mb-m8-metric-pick" aria-pressed={!!selected} onClick={onSelect}>{content}</button>:<div className="rs3-metric">{content}</div>
}
type BreakdownTone="correct"|"incorrect"|"skipped";
function AnswerBreakdown({counts,selected}:{counts:{tone:BreakdownTone;count:number}[];selected:BreakdownTone|null}){
 const total=counts.reduce((sum,p)=>sum+p.count,0);let offset=0;
 const active=counts.find(p=>p.tone===selected);
 return <div className="mb-m8-breakdown" data-m8-group="answer-breakdown">
  <svg viewBox="0 0 48 48" role="img" aria-label={active?statusLabel[active.tone]+": "+fmt(active.count/total*100)+" percent of all questions":counts.map(p=>statusLabel[p.tone]+": "+p.count).join(", ")}>
   <circle cx="24" cy="24" r="18" fill="none" stroke="#ffffff30" strokeWidth="6"/>
   {counts.map(p=>{const share=p.count/total*100,start=offset;offset+=share;return p.count>0?<circle key={p.tone} data-m8-arc cx="24" cy="24" r="18" fill="none" stroke={colors[p.tone]} strokeWidth={selected===p.tone?7:6} pathLength={100} strokeDasharray={share+" 100"} strokeDashoffset={-start} transform="rotate(-90 24 24)" opacity={selected&&selected!==p.tone ? .35 : 1}/>:null})}
   <text x="24" y="27" textAnchor="middle" fill="currentColor" fontSize="8" fontWeight="700">{active?fmt(active.count/total*100,0)+"%":fmt(total,0)}</text>
  </svg><small>{active?statusLabel[active.tone]+" · "+fmt(active.count,0)+"/"+fmt(total,0):"Answer mix"}</small>
 </div>
}
export default function PracticeResultPage(){
 const router=useRouter();
 const [attemptId,setAttemptId]=useState("");
 const [data,setData]=useState<ResultData|null>(null),[diagnostics,setDiagnostics]=useState<Diagnostics|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const [tab,setTab]=useState<Tab>("performance"),[filter,setFilter]=useState<Filter>("all"),[sort,setSort]=useState<Sort>("number"),[reviewPaper,setReviewPaper]=useState(""),[reviewUnit,setReviewUnit]=useState(""),[selected,setSelected]=useState<string|null>(null);
 const [studentId,setStudentId]=useState(""),[bookmarked,setBookmarked]=useState<string[]>([]),[assetUrls,setAssetUrls]=useState<Record<string,string>>({});
 const bookmarkFeedback=useBookmarkFeedback(studentId&&attemptId?studentId+":"+attemptId:"");
 const [liveRank,setLiveRank]=useState<{rank:number;total:number}|null>(null);
 const [achievementProgress,setAchievementProgress]=useState<{scope:string;attempt:string;completed:number;unique:number}|null>(null);
 const [activeTiming,setActiveTiming]=useState<string|null>(null),[primaryId,setPrimaryId]=useState<string|null>(null);
 const [mobileOpen,setMobileOpen]=useState<string|null>(null);
 const [breakdownTone,setBreakdownTone]=useState<BreakdownTone|null>(null),[historyPick,setHistoryPick]=useState("");
 useChartMotion(".rs3",attemptId,!loading&&!!data);
 useEffect(()=>{setBreakdownTone(null);setHistoryPick("")},[attemptId]);
 const captureExpand=useExpandMotion(".rs3-panel[data-mobile-card]",mobileOpen,700);
 const [draftFilter,setDraftFilter]=useState<Filter>("all"),[draftSort,setDraftSort]=useState<Sort>("number"),[draftPaper,setDraftPaper]=useState(""),[draftUnit,setDraftUnit]=useState("");
 const filterDialog=useRef<HTMLDialogElement>(null);
 const [fontSize,setFontSize]=useState(14),[image,setImage]=useState<{src:string;alt:string}|null>(null),[zoom,setZoom]=useState(100);
 const paletteDialog=useRef<HTMLDialogElement>(null),imageDialog=useRef<HTMLDialogElement>(null),lock=useRef(false),mainRef=useRef<HTMLElement>(null);
 useEffect(()=>{const id=new URLSearchParams(window.location.search).get("attempt")||"";setAttemptId(id);if(!id){setError("Attempt reference is missing. Open a completed test from Practice Centre or Analytics.");setLoading(false);}},[]);
 const load=useCallback(async()=>{
  if(!attemptId||lock.current)return;lock.current=true;setLoading(true);setError("");setNotice("");setAchievementProgress(null);
  try{
   const db=createSupabaseBrowserClient();const {data:auth,error:authError}=await db.auth.getUser();if(authError)throw new Error("Unable to verify your session.");if(!auth.user){router.replace("/login");return;}setStudentId(auth.user.id);
   const {data:raw,error:resultError}=await db.rpc("student_get_attempt_result",{p_attempt_id:attemptId});if(resultError||!raw)throw new Error(resultError?.message||"Result unavailable.");
   const result=raw as ResultData;result.questions=Array.isArray(result.questions)?result.questions.slice().sort((a,b)=>a.position-b.position):[];
   // Metadata and timing are optional: a missing migration must not prevent ordinary result review.
   const [detail,links,config,workspace]=await Promise.all([
    db.rpc("student_get_attempt_diagnostics",{p_attempt_id:attemptId}),
    db.from("test_questions").select("id,question_id").eq("test_id",result.attempt.test_id),
    db.from("tests").select("duration_seconds,result_visibility,ends_at,mode,show_solutions").eq("id",result.attempt.test_id).maybeSingle(),db.rpc("student_exam_workspace")
   ]);
   const cfg=config.error?null:config.data;
   const permitted=result.test.show_solutions===true;setPrimaryId(workspace.error?null:workspace.data?.primary_exam_id||null);
   result.test.show_solutions=permitted;
   if(!permitted)result.questions=result.questions.map(q=>({...q,answer_key:null,explanation:null,is_correct:null,awarded_marks:null}));
   let diag:Diagnostics|null=!detail.error&&detail.data?detail.data as Diagnostics:null;
   if(diag){diag={...diag,metadata:Array.isArray(diag.metadata)?diag.metadata:[],segments:Array.isArray(diag.segments)?diag.segments:[]};}
   else {const rawDuration=finite(result.test.duration_seconds??cfg?.duration_seconds);diag={duration_seconds:rawDuration!==null&&rawDuration>0?rawDuration:null,elapsed_seconds:finite(result.attempt.time_taken_seconds),metadata:[],segments:[]};}
   const bank=new Map<string,string>();
   for(const x of links.data||[])if(x.id&&x.question_id)bank.set(x.id,x.question_id);
   for(const x of diag?.metadata||[])if(x.bank_question_id)bank.set(x.question_id,x.bank_question_id);
   result.questions=result.questions.map(q=>({...q,bank_question_id:q.bank_question_id||bank.get(q.question_id)}));
   setDiagnostics(diag);setData(result);setLoading(false);
   // Optional milestone snapshot; never blocks result rendering or the submission RPC.
   const primary=workspace.error?null:workspace.data?.primary_exam_id;
   if(result.attempt.submitted_at&&primary&&result.test.exam_id===primary){const scope=auth.user.id+":"+primary;void Promise.resolve(db.rpc("student_get_analytics_v2",{p_from:null,p_to:null})).then(({data:progress,error})=>{const o=progress?.overall;if(!error&&Array.isArray(progress?.attempts)&&progress.attempts.some((h:{id:string})=>h.id===result.attempt.id)&&Number.isSafeInteger(o?.completed_tests)&&Number.isSafeInteger(o?.unique_questions_attempted))setAchievementProgress({scope,attempt:result.attempt.id,completed:o.completed_tests,unique:o.unique_questions_attempted})}).catch(()=>{});}
   if(result.test.mode==="live"){const {data:rankData}=await db.rpc("student_get_live_rankings",{p_test_id:result.test.id,p_filter:"top",p_search:"",p_page:0});if(rankData?.status==="ready"&&rankData.mine)setLiveRank({rank:Number(rankData.mine.rank),total:Number(rankData.total)});else setLiveRank(null);}
   // Secondary assets/bookmarks must never block the scorecard.
   const ids=[...new Set([...bank.values()])];
   if(ids.length&&permitted){const saved=await db.from("bookmarks").select("question_id").eq("student_id",auth.user.id).in("question_id",ids);if(!saved.error)setBookmarked((saved.data||[]).map(x=>x.question_id));else setNotice("Bookmarks are temporarily unavailable.");}
   if(permitted){
    const assets=result.questions.flatMap(q=>[...(q.prompt?.assets||[]),...(q.stimulus?.assets||[]),...(q.explanation?.assets||[]),...(q.options||[]).flatMap(o=>o?.assets||[]),...correctionAssets(q.corrected_question)]);
    const paths=[...new Set(assets.filter(x=>x?.storage_path).map(x=>String(x.storage_path)))];
    const signed=await Promise.all(paths.map(async path=>{const {data:s}=await db.storage.from("Question Image").createSignedUrl(path,7200);return s?.signedUrl?[path,s.signedUrl] as const:null;}));
    const urls:Record<string,string>={};for(const entry of signed)if(entry)urls[entry[0]]=entry[1];setAssetUrls(urls);
   }
  }catch(e){setError(e instanceof Error?e.message:"Could not load your test result.");}finally{lock.current=false;setLoading(false);}
 },[attemptId,router]);
 useEffect(()=>{if(attemptId)void load();},[attemptId,load]);
 const setView=(value:Tab)=>{setMobileOpen(null);setTab(value);requestAnimationFrame(()=>mainRef.current?.scrollIntoView({block:"start",behavior:"instant" as ScrollBehavior}));};
 const toggleMobileCard=(id:string)=>{
  captureExpand();const closing=mobileOpen===id;setMobileOpen(closing?null:id);
  requestAnimationFrame(()=>{
   if(!window.matchMedia("(max-width:700px)").matches)return;
   const root=mainRef.current,header=root?.querySelector<HTMLElement>('[data-mobile-card="'+id+'"] > .rs3-mobile-toggle');
   if(!header)return;
   const top=Math.max(0,root?.querySelector(".rs3-tabs")?.getBoundingClientRect().bottom??0)+8,rect=header.getBoundingClientRect();
   if(rect.top<top||rect.bottom>window.innerHeight-12){
    const offset=rect.top-top;
    window.scrollBy({top:offset,behavior:window.matchMedia("(prefers-reduced-motion:reduce)").matches?"instant" as ScrollBehavior:"smooth"});
   }
   if(closing&&document.activeElement!==header)header.focus({preventScroll:true});
  });
 };
 useEffect(()=>{
  if(!mobileOpen)return;
  const media=window.matchMedia("(max-width:700px)");
  if(!media.matches){setMobileOpen(null);return;}
  const panel=mainRef.current?.querySelector<HTMLElement>('[data-mobile-card="'+mobileOpen+'"]');
  if(!panel)return;
  let seen=false,frame=0;
  const inspect=()=>{
   frame=0;if(!media.matches){setMobileOpen(null);return;}
   const rect=panel.getBoundingClientRect(),top=Math.max(0,mainRef.current?.querySelector(".rs3-tabs")?.getBoundingClientRect().bottom??0);
   const inView=rect.bottom>top&&rect.top<window.innerHeight;
   if(inView)seen=true;
   else if(seen)setMobileOpen(old=>old===mobileOpen?null:old);
  };
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(inspect)};
  window.addEventListener("scroll",schedule,{passive:true});window.addEventListener("resize",schedule);media.addEventListener("change",schedule);schedule();
  return()=>{window.removeEventListener("scroll",schedule);window.removeEventListener("resize",schedule);media.removeEventListener("change",schedule);if(frame)cancelAnimationFrame(frame)};
 },[mobileOpen]);
 const reattempt=async()=>{if(!data||busy||data.test.mode!=="practice")return;setBusy(true);setNotice("");try{const {data:next,error}=await createSupabaseBrowserClient().rpc("student_reattempt_test",{p_attempt_id:data.attempt.id});if(error||!next)throw new Error(error?.message||"Could not create a new test.");const n=next as {test_id:string;attempt_id:string;duration_seconds:number};if(!n.test_id||!n.attempt_id)throw new Error("New attempt unavailable.");router.push("/practice/session?"+new URLSearchParams({test:n.test_id,attempt:n.attempt_id,minutes:String(Math.ceil(n.duration_seconds/60))}));}catch(e){setNotice(e instanceof Error?e.message:"Could not start a new attempt.");setBusy(false);}};
 const toggleBookmark=async(id:string)=>{
  if(!studentId)return;
  await bookmarkFeedback.run({id,next:!bookmarked.includes(id),persist:async(saved)=>{
   const db=createSupabaseBrowserClient();const response=saved?await db.from("bookmarks").insert({student_id:studentId,question_id:id}):await db.from("bookmarks").delete().eq("student_id",studentId).eq("question_id",id);
   if(response.error)throw response.error;
  },commit:(saved)=>setBookmarked(old=>saved?[...new Set([...old,id])]:old.filter(x=>x!==id))});
 };
 const {items,segments,threshold,tracked}=useMemo(()=>{
  const qs=data?.questions||[],metadata=new Map((diagnostics?.metadata||[]).map(x=>[x.question_id,x])),ids=new Set(qs.map(q=>q.question_id));
  const valid=(diagnostics?.segments||[]).filter(s=>ids.has(s.question_id)&&Number.isFinite(Number(s.start_ms))&&Number.isFinite(Number(s.end_ms))&&Number(s.end_ms)>Number(s.start_ms)).map(s=>({...s,start_ms:Number(s.start_ms),end_ms:Number(s.end_ms)})).sort((a,b)=>a.start_ms-b.start_ms);
  const map=new Map<string,number>();for(const s of valid)map.set(s.question_id,(map.get(s.question_id)||0)+(s.end_ms-s.start_ms)/1000);
  const duration=finite(diagnostics?.duration_seconds);const fallback=duration!==null&&duration>0&&qs.length?duration/qs.length:null;
  const benchmarkFor=(q:Q)=>{const m=metadata.get(q.question_id);return m&&Object.prototype.hasOwnProperty.call(m,"benchmark_seconds")?finite(m.benchmark_seconds):fallback};
  const thresholds=qs.map(benchmarkFor).filter((v):v is number=>v!==null&&v>0);
  const limit=thresholds.length===qs.length&&thresholds.length>0&&thresholds.every(v=>Math.abs(v-thresholds[0])<.01)?thresholds[0]:null;
  const built=qs.map((q,index):Item=>{const status=statusOf(q),seconds=map.get(q.question_id)??null,max=finite(q.marks),earned=finite(q.awarded_marks),benchmark=benchmarkFor(q);return {q,index,meta:metadata.get(q.question_id),status,seconds,loss:(status!=="ungraded"||q.evaluation_status==="dropped_award_all")&&max!==null&&earned!==null?max-earned:null,speed:seconds!==null&&benchmark!==null&&benchmark>0&&(status==="correct"||status==="incorrect")?((seconds<=benchmark?"fast":"slow")+"-"+status) as Speed:null};});
  return {items:built,segments:valid,threshold:limit,tracked:sum([...map.values()])};
 },[data,diagnostics]);
 const units=useMemo(()=>groupItems(items,"unit"),[items]);
 const reviewPapers=useMemo(()=>reviewChoices(items,"paper"),[items]);
 const reviewUnits=useMemo(()=>reviewChoices(items.filter(x=>!draftPaper||reviewPaperKey(x)===draftPaper),"unit",!draftPaper),[items,draftPaper]);
 const scopedItems=useMemo(()=>items.filter(x=>reviewMatches(x,reviewPaper,reviewUnit)),[items,reviewPaper,reviewUnit]);
 const visible=useMemo(()=>{const arr=scopedItems.filter(x=>filter==="all"||x.status===filter||x.speed===filter);if(sort!=="number")arr.sort((a,b)=>a.seconds===null?b.seconds===null?a.index-b.index:1:b.seconds===null?-1:sort==="longest"?b.seconds-a.seconds:a.seconds-b.seconds);return arr;},[scopedItems,filter,sort]);
 const draftCount=items.filter(x=>reviewMatches(x,draftPaper,draftUnit)&&(draftFilter==="all"||x.status===draftFilter||x.speed===draftFilter)).length;
 const appliedPaperLabel=reviewPapers.find(p=>p.id===reviewPaper)?.label;
 const appliedUnitLabel=reviewUnit?reviewChoices(scopedItems,"unit",!reviewPaper).find(u=>u.id===reviewUnit)?.label:undefined;
 const current=visible.find(x=>x.q.question_id===selected)||visible[0];
 const currentIndex=current?visible.indexOf(current):-1;
 const openReview=(f:Filter="all",id?:string,group?:Group)=>{if(!data?.test.show_solutions)return;const groupPapers=group?new Set(group.items.map(reviewPaperKey)):null;setReviewPaper(groupPapers?.size===1?[...groupPapers][0]:"");setReviewUnit(group?.key||"");setFilter(f);setSort("number");setSelected(id||null);setView("solutions");};
 const pick=(id:string)=>{setSelected(id);paletteDialog.current?.close();};
 const openImage=(src:string,alt:string)=>{setImage({src,alt});setZoom(100);imageDialog.current?.showModal();};
 const renderAssets=(assets:any)=>Array.isArray(assets)&&assets.length>0?<div className="rs3-assets">{assets.map((asset:any,i:number)=>{const src=asset?.storage_path?assetUrls[asset.storage_path]:null;return src?<button type="button" key={i} onClick={()=>openImage(src,asset.alt_text||"Question image")} aria-label="Zoom question image"><img src={src} alt={asset.alt_text||"Question image"}/><ZoomIn size={20} aria-hidden="true"/></button>:null;})}</div>:null;
 if(loading)return <PracticeShell><MockMasterLoading mascot="thinking-buddy" title="Preparing your result" message="Good practice deserves a closer look."/></PracticeShell>;
 if(!data)return <PracticeShell><main className="rs3"><Panel title={error.includes("Result awaited")?"Test submitted successfully · Result awaited":"Result unavailable"}><p className="rs3-error">{error||"No completed attempt found."}</p><div className="rs3-actions"><button className="rs3-btn" onClick={()=>void load()}>Retry</button><Link className="rs3-btn" href={error.includes("Result awaited")?"/live-test":"/practice"}>{error.includes("Result awaited")?"Live Tests":"Practice Centre"}</Link></div></Panel></main></PracticeShell>;
 const a=data.attempt,canReview=data.test.show_solutions,score=finite(a.score),maximum=finite(a.max_score),total=items.length,attempted=finite(a.questions_attempted)??(a.correct_count+a.incorrect_count),accuracy=attempted>0?finite(a.accuracy):null;
 const answerCounts:{tone:BreakdownTone;count:number}[]=[{tone:"correct",count:a.correct_count},{tone:"incorrect",count:a.incorrect_count},{tone:"skipped",count:a.unanswered_count}];
 const showAnswerMix=canReview&&total>0&&answerCounts.every(p=>Number.isFinite(p.count)&&p.count>=0)&&answerCounts.reduce((n,p)=>n+p.count,0)===total;
 const pickBreakdown=(tone:BreakdownTone)=>()=>setBreakdownTone(old=>old===tone?null:tone);
 const allLoss=score!==null&&maximum!==null?maximum-score:null;
 const perQuestionLoss=canReview&&items.length>0&&items.every(x=>x.loss!==null)?sum(items.map(x=>x.loss!)):null;
 const reconciled=perQuestionLoss!==null&&allLoss!==null&&Math.abs(perQuestionLoss-allLoss)<.05;
 const wrongLoss=reconciled?sum(items.filter(x=>x.status==="incorrect").map(x=>x.loss!)):null,skipLoss=reconciled?sum(items.filter(x=>x.status==="skipped").map(x=>x.loss!)):null;
 const otherLoss=reconciled?allLoss!-wrongLoss!-skipLoss!:null;
 const lossParts=wrongLoss!==null&&skipLoss!==null&&otherLoss!==null&&wrongLoss>=0&&skipLoss>=0&&otherLoss>=-.01?[{label:"Incorrect answers",v:wrongLoss,tone:"incorrect"},{label:"Skipped questions",v:skipLoss,tone:"skipped"},{label:"Other marks loss",v:Math.max(0,otherLoss),tone:"neutral"}]:[];
 const lossTotal=sum(lossParts.map(x=>x.v));
 const elapsed=finite(diagnostics?.elapsed_seconds)??finite(a.time_taken_seconds),duration=finite(diagnostics?.duration_seconds),remaining=elapsed!==null&&duration!==null&&elapsed>=0&&elapsed<=duration?duration-elapsed:null,used=remaining!==null?pct(elapsed,duration):null;
 const hasTiming=segments.length>0&&tracked>0;
 const timedItems=items.filter(x=>x.seconds!==null),slowest=timedItems.slice().sort((x,y)=>y.seconds!-x.seconds!),visited=items.filter(x=>x.seconds!==null||hasResponse(x.q.response)).length,visitedSkipped=items.filter(x=>x.seconds!==null&&x.status==="skipped").length;
 const distribution=canReview?(["correct","incorrect","skipped","ungraded"] as const).map(k=>({label:statusLabel[k]+" questions",tone:k,v:sum(items.filter(x=>x.status===k&&x.seconds!==null).map(x=>x.seconds!))})).filter(x=>x.tone!=="ungraded"||x.v>0):[{label:"Recorded question time",tone:"blue",v:tracked}];
 const unallocated=elapsed!==null&&elapsed>=tracked?elapsed-tracked:null;
 const distTotal=unallocated!==null?tracked+unallocated:tracked;
 const hasUnitMetadata=items.some(x=>x.meta?.unit);
 const priorities=units.filter(g=>g.key!=="__unclassified"&&g.loss!==null&&g.loss>0).slice(0,2);
 const strengths=units.filter(g=>g.key!=="__unclassified"&&g.correct===g.items.length&&g.correct>0);
 const paperOf=(g:Group)=>g.items[0]?.meta?.paper||"";
 const unitName=(g:Group)=>g.items[0]?.meta?.unit||g.name;
 const practiceHref=(g:Group)=>{const m=g.items[0]?.meta,id=m?.unit_id,paper=m?.paper_id;return id&&paper&&primaryId===data.test.exam_id?"/practice/build-test?"+new URLSearchParams({paper,unit:id}).toString():null;};
 const activeItem=items.find(x=>x.q.question_id===activeTiming);
 const heroArt=()=> <svg className="rs3-hero-art" viewBox="0 0 1440 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g fill="none" stroke="#bdc7ff" strokeWidth="1.2" opacity=".13">{Array.from({length:33},(_,i)=><ellipse key={i} cx="1440" cy="0" rx={35+i*32} ry={40+i*24} transform="rotate(-12 1440 0)"/>)}</g></svg>;
 const history=(data.history||[]).slice().sort((x,y)=>x.attempt_number-y.attempt_number||Date.parse(x.submitted_at||"")-Date.parse(y.submitted_at||""));
 const mobileCard=(id:string,title:string,summary:string,Icon:typeof Target,tone="blue"):MobileCard=>({id,title,summary,Icon,tone,open:mobileOpen===id,toggle:()=>toggleMobileCard(id)});
 const marksCard=mobileCard("marks","Marks Lost",allLoss===null?"Marks loss unavailable":fmt(allLoss,2)+" / "+fmt(maximum,2)+" marks lost",Target,"incorrect");
 const nextCard=mobileCard("next","Your Next Steps",!canReview?"Recommendations not yet released":priorities.length?priorities.length+" priority "+(priorities.length===1?"unit":"units")+" · "+fmt(sum(priorities.map(g=>g.loss!)),2)+" marks to target":a.incorrect_count||a.unanswered_count?"Review this attempt":"Keep practising",ListChecks,"purple");
 const timingCard=mobileCard("timing","Question Timing Chart",timedItems.length+" timed · "+clock(slowest[0]?.seconds)+" longest",Activity);
 const historySelected=history.find(h=>h.id===historyPick);
 const previous=history.filter(h=>h.id!==a.id&&h.attempt_number<a.attempt_number).at(-1);
 const comparable=previous&&score!==null&&maximum!==null&&maximum>0&&finite(previous.score)!==null&&finite(previous.max_score)===maximum;
 const scoreChange=comparable?score!-Number(previous!.score):null;
 // Only call a score a personal best when all prior released attempts in this test series are available and comparable.
 const priorScores=history.filter(h=>h.id!==a.id&&h.attempt_number<a.attempt_number&&h.submitted_at);
 const fullComparableHistory=priorScores.length===a.attempt_number-1&&new Set(priorScores.map(h=>h.attempt_number)).size===priorScores.length&&priorScores.every(h=>finite(h.max_score)===maximum&&finite(h.score)!==null);
 const priorBest=fullComparableHistory&&priorScores.length&&maximum!==null&&maximum>0?Math.max(...priorScores.map(h=>Number(h.score))):null;
 const newBest=score!==null&&priorBest!==null&&score>priorBest;
 const improvement=scoreChange!==null&&scoreChange>0&&previous?.attempt_number===a.attempt_number-1;
 const palette=()=> <><div className="rs3-chart-legend">{(["correct","incorrect","skipped","ungraded"] as const).map(s=><span key={s} data-tone={s}><i/>{statusLabel[s]}</span>)}</div><div className="rs3-palette-grid">{items.map(x=><button key={x.q.question_id} type="button" data-tone={x.status} disabled={!visible.some(v=>v.q.question_id===x.q.question_id)} aria-current={current?.q.question_id===x.q.question_id} aria-label={"Question "+x.q.position+", "+statusLabel[x.status]} onClick={()=>pick(x.q.question_id)}>{x.q.position}</button>)}</div></>;
 const unitList=(time=false)=>{
  const papers=Array.from(new Set(units.map(paperOf))).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  const efficiency=(g:Group)=>g.seconds!==null&&g.seconds>0&&g.timedMarks!==null?g.timedMarks/(g.seconds/60):null;
  if(time){
   const scale=Math.max(0,...units.map(g=>efficiency(g)??0));
   const recorded=units.filter(g=>g.timed>0&&g.seconds!==null);
   const missing=units.filter(g=>g.timed===0||g.seconds===null);
   const ranked=recorded.filter(g=>g.key!=="__unclassified"&&efficiency(g)!==null).slice().sort((x,y)=>(efficiency(y)??0)-(efficiency(x)??0));
   const best=ranked[0];
   return <>
   <div className="rs3-eff-mobile" data-m8-group="efficiency-mobile">
    {best&&<div className="rs3-eff-best"><span className="rs3-eff-best-copy"><small>Highest recorded efficiency</small><b>{unitName(best)}</b><span>{best.timed<best.items.length?"Partial timing · ":""}{best.timed}/{best.items.length} questions timed</span></span><span className="rs3-eff-best-value"><strong>{fmt(efficiency(best),2)}</strong><small>marks/min</small></span></div>}
    {papers.map(p=>{const groups=recorded.filter(g=>paperOf(g)===p);return groups.length>0?<div className="rs3-eff-mobile-paper" key={p}><div className="rs3-eff-mobile-paper-head"><b>{p||"Unclassified paper"}</b><small>Marks/min</small></div>{groups.map(g=>{const rate=efficiency(g);return <button key={g.key} type="button" className="rs3-eff-mobile-row" disabled={!canReview} onClick={()=>openReview("all",undefined,g)} aria-label={"Review "+g.name+", "+(rate===null?"efficiency unavailable":fmt(rate,2)+" marks per recorded minute")}>
     <b>{unitName(g)}</b><strong>{fmt(rate,2)}</strong><ChevronRight size={14} aria-hidden="true"/>
     <span className="rs3-eff-mobile-meta"><span title="Total recorded time">{clock(g.seconds)} total</span><span title="Average per timed question">{clock(g.seconds!==null&&g.timed?g.seconds/g.timed:null)}/Q</span><span title="Accuracy on all graded attempted questions">{ptext(g.accuracy)} acc.</span><span title="Questions with recorded timing">{g.timed}/{g.items.length} timed</span></span>
     <Bar value={rate===null||scale<=0?null:Math.max(0,rate)/scale*100} tone="blue" label={rate===null?"Efficiency unavailable":fmt(rate,2)+" marks per recorded minute; bar relative to highest positive rate in this attempt"}/>
    </button>})}</div>:null})}
    {missing.length>0&&<details className="rs3-eff-missing"><summary><Clock3 size={15} aria-hidden="true"/><span>{missing.length} {missing.length===1?"unit":"units"} without timing data</span><ChevronDown size={15} aria-hidden="true"/></summary><div className="rs3-eff-missing-list">{missing.map(g=><button key={g.key} type="button" disabled={!canReview} onClick={()=>openReview("all",undefined,g)} aria-label={"Review "+g.name+", timing unavailable"}><span>{g.name}</span><span>—</span></button>)}</div></details>}
    {!recorded.length&&!missing.length&&<Empty>No unit timing available.</Empty>}
   </div>
   <div className="rs3-eff-desktop"><div className="rs3-scroll-body rs3-efficiency-list rs3-comparison-list" data-m8-group="efficiency-desktop" tabIndex={0} role="region" aria-label="Scrollable unit time efficiency">
    {papers.map(p=><div key={p}>{p&&<div className="rs3-efficiency-paper">{p}</div>}{units.filter(g=>paperOf(g)===p).map(g=>{const rate=efficiency(g);return <button type="button" key={g.key} className="rs3-compare-row rs3-eff-compare" disabled={!canReview} onClick={()=>openReview("all",undefined,g)} aria-label={"Review "+g.name+", "+fmt(rate,2)+" marks per recorded minute"}>
     <span className="rs3-compare-copy"><b>{unitName(g)}</b><span className="rs3-compare-meta"><span title="Total recorded time">{clock(g.seconds)} total</span><span title="Average per timed question">{clock(g.seconds!==null&&g.timed?g.seconds/g.timed:null)}/Q</span><span title="Accuracy">{ptext(g.accuracy)} acc.</span>{g.timed<g.items.length&&<span title="Questions with recorded timing">{g.timed}/{g.items.length} timed</span>}</span></span>
     <span className="rs3-compare-number"><strong>{fmt(rate,2)}</strong><Bar value={rate===null||scale<=0?null:Math.max(0,rate)/scale*100} tone="blue" label={rate===null?"Efficiency unavailable":fmt(rate,2)+" marks per recorded minute; bar relative to highest positive rate in this attempt"}/></span><ChevronRight size={14} aria-hidden="true"/>
    </button>})}</div>)}
   </div></div></>;
  }
  return <div className="rs3-scroll-body rs3-unit-list" data-m8-group="unit-performance" tabIndex={0} role="region" aria-label={time?"Scrollable unit timing":"Scrollable unit performance"}>
   <div className="rs3-unit-head"><span>Unit</span><span>{time?"Time":"Accuracy"}</span><span>{time?"Avg / Q":"Correct"}</span><span>{time?"Marks/min":"Lost"}</span><span/></div>
   {papers.map(p=><div key={p}>{papers.length>1&&<div className="rs3-unit-paper">{p||"Unclassified paper"}</div>}{units.filter(g=>paperOf(g)===p).map(g=><button key={g.key} type="button" className="rs3-unit-row" disabled={!canReview} onClick={()=>openReview("all",undefined,g)} aria-label={"Review "+g.name}>
    <b>{papers.length===1?g.name:unitName(g)}{time&&<small style={{display:"block",fontWeight:500}}>{g.timed}/{g.items.length} timed · {ptext(g.accuracy)} accuracy</small>}</b>{time?<span>{clock(g.seconds)}</span>:<span className="rs3-unit-accuracy"><span>{ptext(g.accuracy)}</span><Bar value={g.accuracy} tone={g.accuracy===null?"neutral":g.accuracy>=80?"correct":g.accuracy>=60?"skipped":"incorrect"} label={ptext(g.accuracy)+" accuracy"}/></span>}
    <span>{time?clock(g.seconds!==null&&g.timed?g.seconds/g.timed:null):g.correct+"/"+g.items.length}</span><span style={!time&&g.loss!==null&&g.loss>0?{color:"#b91c1c",fontWeight:700}:undefined}>{fmt(time?efficiency(g):g.loss,2)}</span><ChevronRight size={14}/>
   </button>)}</div>)}
  </div>;
 };
 return <PracticeShell><main className="rs3" ref={mainRef}>
  {bookmarkFeedback.view}
  {!busy&&!image&&tab==="performance"&&achievementProgress?.attempt===a.id&&achievementProgress.scope===studentId+":"+primaryId&&<AchievementCelebration key={achievementProgress.scope} scope={achievementProgress.scope} completed={achievementProgress.completed} unique={achievementProgress.unique}/>}
  <div className="rs3-heading rs3-branded-heading">{heroArt()}<Link className="rs3-back rs3-back-icon" href={data.test.mode==="live"?"/live-test":"/practice"} aria-label={data.test.mode==="live"?"Back to Live Tests":"Back to Practice Centre"} title={data.test.mode==="live"?"Live Tests":"Practice Centre"}><ArrowLeft size={18}/></Link><div className="rs3-heading-copy"><h1>{displayTitle(data.test.title||"")}</h1></div><span className="rs3-completed"><Check size={15}/> Completed</span></div>
  {data.test.mode==="live"&&<div className="rs3-live-rank"><Trophy size={24}/><div><small>Your rank</small><strong>{liveRank?"#"+liveRank.rank:"Rankings awaited"}{liveRank&&<small> / {liveRank.total} ranked</small>}</strong></div><button type="button" onClick={()=>setView("leaderboard")}>Rankings <ChevronRight size={15}/></button></div>}
  <div className="rs3-tabs" data-live={data.test.mode==="live"} role="group" aria-label="Result sections">{([{id:"performance",label:"Performance",Icon:Activity},{id:"time",label:"Time Analysis",Icon:Clock3},{id:"solutions",label:"Solutions",Icon:BookOpen},{id:"leaderboard",label:"Leaderboard",Icon:Trophy}] as const).filter(t=>t.id!=="leaderboard"||data.test.mode==="live").map(t=><button key={t.id} type="button" aria-pressed={tab===t.id} onClick={()=>setView(t.id)}><t.Icon size={18} aria-hidden="true"/><span>{t.label}</span></button>)}</div>
  {tab==="leaderboard"&&data.test.mode==="live"&&<LiveRankings testId={data.test.id} compact/>}
  <style jsx global>{`
    .rs3-tabs[data-live=true]{grid-template-columns:repeat(4,minmax(0,1fr))}
    .rs3-live-rank{display:flex;align-items:center;gap:12px;background:#f0f9ff;border:1px solid #bae6fd;border-radius:12px;padding:12px;color:#0369a1}
    .rs3-live-rank>div{display:grid;gap:3px;flex:1}.rs3-live-rank small{font-size:12px;font-weight:400;color:#526079}.rs3-live-rank strong{font-size:18px}.rs3-live-rank button{background:#0369a1;color:white;display:flex;align-items:center;gap:4px;border:0;border-radius:7px;padding:10px;cursor:pointer;font-weight:600;font-size:12px}
    @media(max-width:700px){.rs3-tabs[data-live=true] button{flex-direction:column;gap:3px;font-size:10px;min-height:48px;padding:4px 1px}.rs3-tabs[data-live=true] button svg{display:block;width:15px;height:15px}.rs3-live-rank{padding:9px}.rs3-live-rank strong{font-size:16px}}
  `}</style>
  {(notice||error)&&<p className="rs3-error" role="alert">{notice||error}</p>}
  {tab==="performance"&&<div className="rs3-stack rs3-accordion-view">
   {a.submitted_at&&(newBest||improvement)&&<div className="mb-achievement-score"><span><Trophy size={22} aria-hidden="true"/></span><div><strong>{newBest?"New personal best":"Score improved"}</strong><small>{newBest?"Best score in this test series":"Compared with your previous attempt of this test"} · {fmt(newBest?priorBest:previous?.score,2)} → {fmt(score,2)}</small></div><b>+{fmt(newBest?score!-priorBest!:scoreChange,2)}</b></div>}
   <section className="rs3-hero rs3-summary-hero" data-m8-group="result-summary">{heroArt()}
    <div className="rs3-summary-cell rs3-hero-score"><small>Your score</small><div><strong>{fmt(score,2)}</strong><span>/ {fmt(maximum,2)}</span></div><div className="rs3-summary-progress"><Bar value={pct(score,maximum)} label={ptext(pct(score,maximum))+" of maximum score"}/><small>{ptext(pct(score,maximum))}</small></div></div>
    <div className="rs3-summary-cell"><small>Accuracy</small><div className="mb-m8-accuracy-line"><strong>{ptext(accuracy)}</strong>{showAnswerMix&&<AnswerBreakdown counts={answerCounts} selected={breakdownTone}/>}</div><Bar value={accuracy} label={ptext(accuracy)+" accuracy"}/></div>
    <div className="rs3-summary-cell"><small>Attempt rate</small><strong>{ptext(pct(attempted,total))}</strong><div className="rs3-summary-progress"><Bar value={pct(attempted,total)} label={fmt(attempted)+" of "+total+" attempted"}/><small>{fmt(attempted)}/{total}</small></div></div>
    <div className="rs3-summary-cell"><small>Time taken</small><strong>{clock(elapsed)}</strong>{used!==null?<div className="rs3-summary-progress"><Bar value={used} label={ptext(used)+" of allotted time"}/><small>{ptext(used)}</small></div>:<small>{duration!==null?"of "+clock(duration):"Recorded test time"}</small>}</div>
   </section>
   <div className="rs3-metrics"><Metric value={fmt(a.correct_count)} label="Correct" tone="correct" Icon={CheckCircle2} onSelect={showAnswerMix?pickBreakdown("correct"):undefined} selected={breakdownTone==="correct"}/><Metric value={fmt(a.incorrect_count)} label="Incorrect" tone="incorrect" Icon={XCircle} onSelect={showAnswerMix?pickBreakdown("incorrect"):undefined} selected={breakdownTone==="incorrect"}/><Metric value={fmt(a.unanswered_count)} label="Skipped" tone="skipped" Icon={AlertCircle} onSelect={showAnswerMix?pickBreakdown("skipped"):undefined} selected={breakdownTone==="skipped"}/><Metric value={fmt(allLoss,2)} label="Marks lost" tone="purple" Icon={Target}/></div>
   <div className="rs3-grid rs3-even rs3-pair-fixed">
    <section className="rs3-panel rs3-loss-panel" data-mobile-card={marksCard.id} data-mobile-open={marksCard.open}>
     <MobileCardToggle card={marksCard}/><div className="rs3-loss-heading"><h2>Marks Lost</h2><strong>{fmt(allLoss,2)} <small>/ {fmt(maximum,2)}</small></strong></div>
     <div className="rs3-loss-content">
      {lossParts.length>0?<><div className="rs3-bar rs3-loss-bar" role="img" aria-label={lossParts.map(p=>p.label+": "+fmt(p.v,2)).join(", ")}>{lossParts.filter(p=>p.v>0).map(p=><span key={p.label} data-tone={p.tone} style={{width:(p.v/Math.max(maximum??0,lossTotal,1)*100)+"%"}}/>)}</div>
      <button type="button" className="rs3-loss-line" data-tone="incorrect" disabled={!canReview||!a.incorrect_count} onClick={()=>openReview("incorrect")}><XCircle size={21}/><span><b>Incorrect</b><small>{a.incorrect_count} questions</small></span><strong>{wrongLoss?"−"+fmt(wrongLoss,2):"0"}</strong><ChevronRight size={16}/></button>
      <button type="button" className="rs3-loss-line" data-tone="skipped" disabled={!canReview||!a.unanswered_count} onClick={()=>openReview("skipped")}><AlertCircle size={21}/><span><b>Skipped</b><small>{a.unanswered_count} questions</small></span><strong>{skipLoss?"−"+fmt(skipLoss,2):"0"}</strong><ChevronRight size={16}/></button>
      {otherLoss!==null&&otherLoss>.01&&<div className="rs3-loss-line" data-tone="neutral"><Target size={20}/><span><b>Other loss</b><small>Other scoring adjustments</small></span><strong>−{fmt(otherLoss,2)}</strong><span/></div>}
      {maximum!==null&&allLoss!==null&&allLoss>maximum&&<small>Loss includes negative marking; bar scaled to total loss.</small>}</>:<Empty>{allLoss===0?"No marks lost.":canReview?"Question-level loss breakdown unavailable.":"Question-level grading is restricted."}</Empty>}
     </div><MobileCardClose card={marksCard}/>
    </section>
    <section className="rs3-panel rs3-next-panel" data-mobile-card={nextCard.id} data-mobile-open={nextCard.open}>
     <MobileCardToggle card={canReview&&priorities.length?{...nextCard,summary:priorities.length+" priority "+(priorities.length===1?"unit":"units")}:nextCard} extra={canReview&&priorities.length>0?<span className="rs3-next-mobile-total" title="Total marks lost in the recommended units"><b>{fmt(sum(priorities.map(g=>g.loss!)),2)} marks</b><small>To target</small></span>:undefined}/>
     <div className="rs3-next-head">
      <div><h2>Your Next Steps</h2>{canReview&&priorities.length>0&&<small>Start with the unit that cost you the most marks</small>}</div>
      {canReview&&priorities.length>0&&<div className="rs3-next-total" title="Total marks lost in the recommended units"><strong>{fmt(sum(priorities.map(g=>g.loss!)),2)}</strong><small>marks to target</small></div>}
     </div>
     <div className="rs3-next-list">
      {canReview&&priorities.map((g,index)=>{const href=practiceHref(g);return <div className="rs3-next-step rs3-priority-step" data-priority={g.incorrect>0?"revise":"practice"} key={g.key}>
       <span className="rs3-priority-number">{String(index+1).padStart(2,"0")}</span><span className="rs3-next-mobile-icon" aria-hidden="true">{g.incorrect>0?<Target size={19}/>:<BookOpen size={19}/>}</span><span className="rs3-next-mobile-title">{unitName(g)}</span><span className="rs3-next-mobile-loss"><b>−{fmt(g.loss,2)}</b><small>marks</small></span><div className="rs3-priority-copy"><div className="rs3-priority-heading"><b className="rs3-priority-title">{g.incorrect>0?"Revise ":"Practise "}{unitName(g)}</b><span className="rs3-priority-loss">−{fmt(g.loss,2)} marks</span></div>
       <div className="rs3-priority-evidence"><span className="rs3-priority-accuracy"><Bar value={g.accuracy} tone={g.accuracy===null?"neutral":g.accuracy>=80?"correct":g.accuracy>=60?"skipped":"incorrect"} label={ptext(g.accuracy)+" accuracy"}/><b>{ptext(g.accuracy)}</b> accuracy</span>{g.incorrect>0&&<span className="rs3-priority-wrong">{g.incorrect} incorrect</span>}{g.skipped>0&&<span className="rs3-priority-skipped">{g.skipped} skipped</span>}</div></div>
       <div className="rs3-next-actions"><span className="rs3-next-mobile-action">{g.incorrect>0?"Revise first":"Practise first"}</span><button type="button" className="rs3-btn" aria-label={(g.incorrect?"Review mistakes in ":g.skipped?"Review skipped questions in ":"Review ")+unitName(g)} onClick={()=>openReview(g.incorrect?"incorrect":g.skipped?"skipped":"all",undefined,g)}>Review</button>{href&&<Link className={"rs3-btn rs3-practise"+(index===0?" rs3-practise-primary":"")} href={href} aria-label={"Practise "+unitName(g)}>Practise <ChevronRight size={12}/></Link>}</div>
      </div>})}
      {canReview&&!priorities.length&&a.incorrect_count>0&&<div className="rs3-next-step rs3-priority-fallback"><div className="rs3-priority-copy"><b>Review incorrect answers</b><small>{a.incorrect_count} incorrect responses</small></div><div className="rs3-next-actions"><button type="button" className="rs3-btn" aria-label="Review incorrect answers" onClick={()=>openReview("incorrect")}>Review</button></div></div>}
      {canReview&&!priorities.length&&a.unanswered_count>0&&<div className="rs3-next-step rs3-priority-fallback"><div className="rs3-priority-copy"><b>Improve attempt coverage</b><small>{a.unanswered_count} skipped questions</small></div><div className="rs3-next-actions"><button type="button" className="rs3-btn" aria-label="Review skipped questions" onClick={()=>openReview("skipped")}>Review</button></div></div>}
      {!canReview?<Empty>Personalised recommendations appear when solutions are released.</Empty>:!priorities.length&&!a.incorrect_count&&!a.unanswered_count&&<Empty>Keep practising to maintain your performance.</Empty>}
      {canReview&&priorities.length>0&&!priorities.some(g=>practiceHref(g))&&<Link className="rs3-btn rs3-next-builder" href={primaryId===data.test.exam_id?"/practice/build-test":"/profile?exam=1"}>{primaryId===data.test.exam_id?"Build targeted practice":"Switch to this exam"} <ArrowRight size={14}/></Link>}
     </div>
     {canReview&&strengths.length>0&&<div className="rs3-next-strength-strip"><b>All correct in this attempt <span>({sum(strengths.map(g=>g.correct))} questions)</span></b><div className="rs3-next-strength-chips">{strengths.map(g=><button type="button" className="rs3-strength-chip" key={g.key} onClick={()=>openReview("correct",undefined,g)} aria-label={"Review correct answers in "+g.name}><Check size={12} aria-hidden="true"/>{unitName(g)}</button>)}</div></div>}
     <MobileCardClose card={nextCard}/>
    </section>
   </div>
   <div className="rs3-grid rs3-even rs3-pair-scroll">
    <Panel title="Unit-wise Performance" subtitle="Accuracy based on graded attempted questions" mobile={mobileCard("units","Unit-wise Performance",!canReview?"Grading not yet released":hasUnitMetadata?units.filter(g=>g.key!=="__unclassified").length+" units analysed":"Unit data unavailable",Activity)}>
     {!canReview?<Empty>Available when solutions are released.</Empty>:hasUnitMetadata?unitList():<Empty>No unit classification available for this attempt.</Empty>}
    </Panel>
    <Panel title="Attempt History" mobile={mobileCard("history","Attempt History",history.length+" completed "+(history.length===1?"attempt":"attempts"),History,"neutral")}>
     <div className="rs3-scroll-body rs3-history-body" tabIndex={0} role="region" aria-label="Scrollable attempt history">
      {history.length===1?<div className="rs3-single-history"><div className="rs3-head-number"><strong>{fmt(history[0].score,2)} / {fmt(history[0].max_score,2)}</strong><small>First completed attempt</small></div><Bar value={pct(finite(history[0].score),finite(history[0].max_score))} label="Score as share of maximum"/><div className="rs3-coverage-stats"><div><strong>{history[0].correct_count+history[0].incorrect_count>0?ptext(history[0].accuracy):"—"}</strong><small>Accuracy</small></div><div><strong>{clock(history[0].time_taken_seconds)}</strong><small>Time taken</small></div></div></div>:history.length>1?<><div className="rs3-history-chart" data-m8-group="attempt-history" data-m8-selected={!!historySelected} role="group" aria-label="Recent attempt scores, scaled to maximum marks">{history.slice(-8).map(h=>{const percent=pct(finite(h.score),finite(h.max_score));return <button type="button" key={h.id} className="rs3-history-col mb-m8-history-pick" data-current={h.id===a.id} data-m8-active={historyPick===h.id} aria-pressed={historyPick===h.id} aria-label={"Attempt "+h.attempt_number+", "+fmt(h.score,2)+" of "+fmt(h.max_score,2)+" marks"} onPointerEnter={e=>{if(e.pointerType==="mouse")setHistoryPick(h.id)}} onPointerLeave={e=>{if(e.pointerType==="mouse"&&document.activeElement!==e.currentTarget)setHistoryPick(old=>old===h.id?"":old)}} onFocus={()=>setHistoryPick(h.id)} onBlur={()=>setHistoryPick(old=>old===h.id?"":old)} onClick={()=>setHistoryPick(h.id)} title={fmt(h.score,2)+" / "+fmt(h.max_score,2)+" marks"}><b>{fmt(h.score,2)}</b><div className="rs3-history-track"><i style={{height:Math.max(0,Math.min(100,percent??0))+"%"}}/></div><small>#{h.attempt_number}{h.id===a.id?" · Current":""}</small></button>})}</div><small className="mb-m8-history-readout" aria-live="polite">{historySelected?"Attempt #"+historySelected.attempt_number+" · "+fmt(historySelected.score,2)+"/"+fmt(historySelected.max_score,2)+" marks · "+clock(historySelected.time_taken_seconds):""}</small><small>{scoreChange!==null?(scoreChange>0?"+":"")+fmt(scoreChange,2)+" marks vs previous · ":""}Question sets may differ.</small><table className="rs3-table"><thead><tr><th>Attempt</th><th>Score</th><th>Accuracy</th><th>Time</th></tr></thead><tbody>{history.map(h=><tr key={h.id} title={dateOf(h.submitted_at)}><td>#{h.attempt_number}{h.id===a.id?" · Current":""}</td><td>{fmt(h.score,2)} / {fmt(h.max_score,2)}</td><td>{h.correct_count+h.incorrect_count>0?ptext(h.accuracy):"—"}</td><td>{clock(h.time_taken_seconds)}</td></tr>)}</tbody></table></>:<Empty>No completed attempt history.</Empty>}
     </div>
    </Panel>
   </div>
   <div className="rs3-actions"><Link className="rs3-btn" href="/dashboard">Dashboard</Link>{data.test.mode==="practice"&&<button className="rs3-btn" disabled={busy} onClick={()=>void reattempt()}><RefreshCw size={16}/>{busy?"Preparing…":"Reattempt test"}</button>}<button className="rs3-btn primary" onClick={()=>openReview("all")} disabled={!canReview}>View solutions <ArrowRight size={16}/></button></div>
  </div>}
  {tab==="time"&&<div className="rs3-stack rs3-accordion-view">
   <section className="rs3-hero rs3-time-hero">{heroArt()}<h2>Time utilisation</h2><div className="rs3-time-stats">{[{label:"Allotted time",v:clock(duration)},{label:"Time taken",v:clock(elapsed)},{label:"Time remaining",v:clock(remaining)},{label:"Time utilised",v:ptext(used)}].map(x=><div key={x.label}><strong>{x.v}</strong><small>{x.label}</small></div>)}</div>{used!==null&&<div className="rs3-bar" role="img" aria-label={fmt(used)+" percent time utilised"}><span style={{width:Math.max(0,Math.min(100,used))+"%"}}/></div>}</section>
   {!hasTiming?<Panel title="Question timing unavailable"><Empty>No recorded timing for this attempt. Older attempts are not estimated.</Empty></Panel>:<>
   <div className="rs3-grid rs3-even rs3-pair-fixed">
    <Panel title="Time distribution" mobile={mobileCard("distribution","Time Distribution",clock(tracked)+" recorded · "+clock(timedItems.length?tracked/timedItems.length:null)+"/Q",Clock3)}>
     <div className="rs3-time-summary" data-m8-group="time-distribution"><Stacked parts={[...distribution,...(unallocated!==null?[{label:"Unallocated",tone:"neutral",v:unallocated}]:[])]} total={distTotal} label="Time distribution" format={clock}/>
     <div className="rs3-head-number"><strong>{clock(timedItems.length?tracked/timedItems.length:null)}</strong><small>Average per timed question</small></div></div>
    </Panel>
    <Panel title="Question coverage" mobile={mobileCard("coverage","Question Coverage",visited+"/"+total+" visited · "+timedItems.length+" timed",CheckCircle2,"correct")}>
     <div className="rs3-time-summary" data-m8-group="time-coverage"><div className="rs3-head-number"><strong>{visited} / {total}</strong><small>Visited or answered</small></div><Stacked parts={[{label:"Answered",v:Math.max(0,visited-visitedSkipped),tone:"blue"},{label:"Visited but skipped",v:visitedSkipped,tone:"skipped"},{label:"No recorded visit",v:Math.max(0,total-visited),tone:"neutral"}]} total={total} label="Question coverage" format={v=>fmt(v,0)}/><div className="rs3-coverage-recorded"><span>Timing captured</span><b>{timedItems.length} / {total}</b><Bar value={pct(timedItems.length,total)} label={timedItems.length+" questions with recorded time"}/></div></div>
    </Panel>
   </div>
   <div className="rs3-grid rs3-even rs3-pair-fixed">
    <Panel title="Speed vs Accuracy" mobile={mobileCard("speed","Speed vs Accuracy",canReview&&items.some(x=>x.speed!==null)?items.filter(x=>x.speed==="slow-incorrect").length+" slow & incorrect · "+items.filter(x=>x.speed==="fast-correct").length+" fast & correct":"Speed data unavailable",Activity)}>
     <div className="rs3-time-summary">{canReview&&items.some(x=>x.speed!==null)?<><div className="rs3-speed-grid">{speeds.map(s=>{const n=items.filter(x=>x.speed===s.id).length;return <button type="button" className="rs3-speed" key={s.id} data-tone={s.tone} disabled={!n} onClick={()=>openReview(s.id)}><div><strong>{n}</strong><ChevronRight size={18}/></div><span>{s.label}</span></button>})}</div><small className="rs3-threshold">{threshold!==null?<>Fast ≤ {clock(threshold)} · Slow &gt; {clock(threshold)}</>:"Speed compared with the allotted time per question in its paper or section."}</small></>:<Empty>Requires allowed question grading and a known test duration.</Empty>}</div>
    </Panel>
    <section className="rs3-panel rs3-timing-panel" data-mobile-card={timingCard.id} data-mobile-open={timingCard.open}>
     <MobileCardToggle card={timingCard}/><div className="rs3-panel-head"><h2>Question Timing Chart</h2></div>
     <div className="rs3-time-summary">
      <div className="rs3-timing-readout" aria-live="polite">{activeItem?<><div><b>Q{activeItem.q.position}</b><strong>{activeItem.seconds===null?"Not recorded":fmt(activeItem.seconds,1)+"s"}</strong>{canReview&&<span data-tone={activeItem.status} style={{color:"var(--tone)"}}>{statusLabel[activeItem.status]}</span>}</div>{canReview&&<button type="button" className="rs3-btn" onClick={()=>openReview("all",activeItem.q.question_id)}>Review <ChevronRight size={12}/></button>}</>:<><div><span>Avg / timed Q</span><strong>{fmt(tracked/Math.max(1,timedItems.length),1)}s</strong></div><div><span>Longest</span><strong>{fmt(slowest[0]?.seconds,1)}s</strong></div></>}</div>
      {(()=>{const peak=Math.max(1,...timedItems.map(x=>x.seconds!)),bound=Math.max(peak,threshold!==null&&threshold<=peak*1.5?threshold:0),rough=bound/3,mag=10**Math.floor(Math.log10(rough)),step=([1,2,2.5,5,10].find(v=>v*mag>=rough)??10)*mag,max=step*3,ticks=[0,step,step*2,max],benchmark=threshold!==null&&threshold<=max;
      return <><div className="rs3-timing-plot" data-m8-group="question-timing" data-m8-selected={!!activeItem} role="group" aria-label="Recorded question timings in seconds">
       <div className="rs3-timing-axis" aria-hidden="true">{ticks.map(t=><span key={t} style={{bottom:t/max*100+"%"}}>{fmt(t,2)}s</span>)}</div>
       <div className="rs3-timing-scroll" tabIndex={0} role="region" aria-label="Scroll through question timing bars">
        <div className="rs3-timing-track">
         <div className="rs3-timing-grid" aria-hidden="true">{ticks.map(t=><i key={t} style={{bottom:t/max*100+"%"}}/>)}{benchmark&&<i className="rs3-benchmark" style={{bottom:threshold!/max*100+"%"}}/>}</div>
         {items.map((x,i)=>{const id=x.q.question_id,label="Question "+x.q.position+", "+(x.seconds===null?"time not recorded":fmt(x.seconds,1)+" seconds")+(canReview?", "+statusLabel[x.status]:"");return <button key={id} type="button" className="rs3-timing-column" data-active={activeTiming===id} aria-label={label} onPointerEnter={e=>{if(e.pointerType==="mouse")setActiveTiming(id)}} onPointerLeave={e=>{if(e.pointerType==="mouse"&&document.activeElement!==e.currentTarget)setActiveTiming(old=>old===id?null:old)}} onFocus={()=>setActiveTiming(id)} onBlur={()=>setActiveTiming(old=>old===id?null:old)} onClick={e=>{setActiveTiming(id);if(canReview&&(e.detail===0||window.matchMedia("(hover: hover) and (pointer: fine)").matches))openReview("all",id)}}>
          <span className="rs3-timing-slot">{x.seconds!==null?<span className="rs3-timing-fill" style={{height:Math.min(100,x.seconds/max*100)+"%",background:canReview?colors[x.status]:"#6478ed"}}/>:<span className="rs3-timing-missing"/>}</span><span className="rs3-timing-label">{total<=20||i===0||(i+1)%5===0||i===total-1?"Q"+x.q.position:""}</span>
         </button>})}
        </div>
       </div>
      </div><div className="rs3-chart-legend">{canReview&&(["correct","incorrect","skipped","ungraded"] as const).filter(s=>s!=="ungraded"||items.some(x=>x.status==="ungraded")).map(s=><span data-tone={s} key={s}><i/>{statusLabel[s]}</span>)}{items.some(x=>x.seconds===null)&&<span data-tone="neutral"><i/>No timing</span>}{threshold!==null&&<span className="rs3-benchmark-label">{benchmark&&<i/>}Avg allotted {fmt(threshold,1)}s{!benchmark?" (above chart)":""}</span>}</div></>;
      })()}
     </div><MobileCardClose card={timingCard}/>
    </section>
   </div>
   <div className="rs3-grid rs3-even rs3-pair-scroll">
    <Panel title="Most Time-consuming Questions" subtitle={slowest.length+" timed · longest first"} mobile={mobileCard("slowest","Most Time-consuming Questions",slowest.length?"Q"+slowest[0].q.position+" · "+clock(slowest[0].seconds)+" longest":"No recorded timing",Clock3)}>
     <div className="rs3-scroll-body rs3-comparison-list" data-m8-group="longest-timings" tabIndex={0} role="region" aria-label="Scrollable longest question timings">{slowest.map(x=>{
      const tone=canReview?x.status:"blue";
      return <button type="button" className="rs3-compare-row rs3-slow-compare" key={x.q.question_id} disabled={!canReview} onClick={()=>openReview("all",x.q.question_id)} aria-label={"Review question "+x.q.position+", "+clock(x.seconds)+(canReview?", "+statusLabel[x.status]:"")}>
       <span className="rs3-compare-q" data-tone={tone}>Q{x.q.position}</span>
       <span className="rs3-compare-copy"><b>{x.meta?.unit||nice(x.q.question_type)||"Question"}</b>{canReview&&<span className="rs3-compare-status" data-tone={tone}><i/>{statusLabel[x.status]}</span>}</span>
       <span className="rs3-compare-number"><strong>{clock(x.seconds)}</strong><Bar value={pct(x.seconds,slowest[0]?.seconds??null)} tone={tone} label={clock(x.seconds)+" recorded time; bar relative to longest recorded question"}/></span><ChevronRight size={14} aria-hidden="true"/>
      </button>})}</div>
    </Panel>
    <Panel title="Unit-wise Time Efficiency" subtitle="Marks/min · relative to best unit" mobile={mobileCard("efficiency","Unit-wise Time Efficiency",canReview&&hasUnitMetadata?units.filter(g=>g.timed>0&&g.seconds!==null&&g.key!=="__unclassified").length+" of "+units.filter(g=>g.key!=="__unclassified").length+" units timed · marks/min":"Unit timing unavailable",Activity)}>
     {canReview&&hasUnitMetadata?unitList(true):<Empty>Requires unit classification and released grading.</Empty>}
    </Panel>
   </div></>}
  </div>}
  {tab==="solutions"&&<div className="rs3-stack rs3-t8-solutions">
   {!canReview?<Panel title="Solutions not available"><Empty>Question solutions are restricted or have not been released for this test.</Empty></Panel>:<>
     <div className="rs3-t8-filters" role="group" aria-label="Filter by answer status">{(["all","correct","incorrect","skipped",...(items.some(x=>x.status==="ungraded")?["ungraded"]:[])] as Filter[]).map(k=><button type="button" key={k} aria-pressed={filter===k} onClick={()=>{setFilter(k);setSelected(null)}}>{k==="all"?"All":k==="incorrect"?"Wrong":statusLabel[k as Status]} {scopedItems.filter(x=>k==="all"||x.status===k).length}</button>)}</div>
     <div className="rs3-t8-filterbar"><div className="rs3-t8-filter-summary"><span aria-live="polite">{visible.length} {visible.length===1?"question":"questions"} · {sort==="number"?"Original order":sort==="longest"?"Longest time first":"Shortest time first"}</span>{speeds.some(s=>s.id===filter)&&<strong>{speeds.find(s=>s.id===filter)?.label}</strong>}</div><button type="button" className="rs3-btn" aria-haspopup="dialog" aria-controls="rs3-t8-filter-dialog" onClick={()=>{setDraftFilter(filter);setDraftSort(sort);setDraftPaper(reviewPaper);setDraftUnit(reviewUnit);filterDialog.current?.showModal()}}><SlidersHorizontal size={15} aria-hidden="true"/> Filters &amp; Sort</button></div>
     <dialog id="rs3-t8-filter-dialog" ref={filterDialog} className="mb-filter-glass-dialog rs3-t8-filter-dialog" aria-labelledby="rs3-t8-filter-title"><header><div><h2 id="rs3-t8-filter-title">Filters &amp; Sort</h2><small>Review questions your way</small></div><button type="button" className="mb-filter-close" aria-label="Close filters" onClick={()=>filterDialog.current?.close()}><X size={20} aria-hidden="true"/></button></header><div className="mb-filter-dialog-fields">
      <label>Paper<select aria-label="Filter solutions by paper" value={draftPaper} onChange={e=>{setDraftPaper(e.target.value);setDraftUnit("")}}><option value="">All papers</option>{reviewPapers.map(p=><option key={p.id} value={p.id}>{p.label} ({p.count})</option>)}</select></label>
      <label>Unit<select aria-label="Filter solutions by unit" value={draftUnit} onChange={e=>setDraftUnit(e.target.value)}><option value="">All units</option>{reviewUnits.map(u=><option key={u.id} value={u.id}>{u.label} ({u.count})</option>)}</select></label>
      {hasTiming&&<fieldset><legend>Time category</legend><label><input type="radio" name="rs3-t8-time" checked={!speeds.some(s=>s.id===draftFilter)} onChange={()=>setDraftFilter(old=>speeds.some(s=>s.id===old)?"all":old)}/> All questions</label>{speeds.map(s=><label key={s.id}><input type="radio" name="rs3-t8-time" checked={draftFilter===s.id} onChange={()=>setDraftFilter(s.id)}/>{s.label}</label>)}<p className="rs3-t8-filter-note">A time category replaces the answer-status filter. Paper and unit selections stay unchanged.</p></fieldset>}
      <fieldset><legend>Question order</legend>{([{id:"number",label:"Original order"},...(hasTiming?[{id:"longest",label:"Longest time first"},{id:"shortest",label:"Shortest time first"}]:[])] as {id:Sort;label:string}[]).map(s=><label key={s.id}><input type="radio" name="rs3-t8-order" checked={draftSort===s.id} onChange={()=>setDraftSort(s.id)}/>{s.label}</label>)}</fieldset>
     </div><p className="mb-filter-summary" aria-live="polite">{draftCount} matching {draftCount===1?"question":"questions"}</p><footer><button type="button" className="mb-filter-reset" onClick={()=>{setDraftFilter("all");setDraftSort("number");setDraftPaper("");setDraftUnit("")}}>Reset</button><button type="button" className="mb-filter-done" onClick={()=>{if(draftFilter!==filter||draftPaper!==reviewPaper||draftUnit!==reviewUnit)setSelected(null);setFilter(draftFilter);setSort(draftSort);setReviewPaper(draftPaper);setReviewUnit(draftUnit);filterDialog.current?.close()}}>Apply filters</button></footer></dialog>
    {(reviewPaper||reviewUnit)&&<div className="rs3-t8-filterbar"><span className="rs3-t8-filter-summary">{[appliedPaperLabel,appliedUnitLabel].filter(Boolean).join(" · ")||"Paper / unit filter"}</span><button type="button" className="rs3-btn" onClick={()=>{setReviewPaper("");setReviewUnit("");setSelected(null)}}>Clear <X size={14} aria-hidden="true"/></button></div>}
    {current?(()=>{const q=current.q,opts=Array.isArray(q.options)?q.options:[],answer=answerOf(q.answer_key),chosenIds=Array.isArray(q.response)?q.response.map(String):[String(q.response)],keyIds=Array.isArray(answer)?answer.map(String):[String(answer)],explanation=textOf(q.explanation),hasKey=hasResponse(answer);return <div className="rs3-solution-grid">
      <section className="rs3-panel rs3-question rs3-t8-question" style={{"--question-size":fontSize+"px"} as CSSProperties}>
        <div className="rs3-t8-head"><div className="rs3-t8-head-top"><b className="rs3-t8-number">Question {String(q.position).padStart(2,"0")} / {total}</b><span className="rs3-t8-result" data-tone={current.status}>{current.status==="correct"&&<Check size={15} aria-hidden="true"/>}{q.evaluation_status==="dropped_award_all"?"Dropped · bonus":statusLabel[current.status]} · {fmt(q.awarded_marks,2)}/{fmt(q.marks,2)}</span></div><div className="rs3-t8-head-bottom"><span className="rs3-t8-time"><Clock3 size={14} aria-hidden="true"/> {current.seconds===null?"Time not recorded":clock(current.seconds)+" spent"}</span><div className="rs3-t8-tools" role="group" aria-label="Question controls"><button type="button" aria-label="Decrease question text size" title="Zoom out" disabled={fontSize<=12} onClick={()=>setFontSize(v=>Math.max(12,v-2))}><ZoomOut size={19} aria-hidden="true"/></button><button type="button" aria-label="Increase question text size" title="Zoom in" disabled={fontSize>=20} onClick={()=>setFontSize(v=>Math.min(20,v+2))}><ZoomIn size={19} aria-hidden="true"/></button><span className="rs3-t8-tool-divider" aria-hidden="true"/>{q.bank_question_id&&<button type="button" data-mb-bookmark data-mb-pop={bookmarkFeedback.pop===q.bank_question_id} aria-busy={bookmarkFeedback.pending===q.bank_question_id} disabled={!!bookmarkFeedback.pending} aria-pressed={bookmarked.includes(q.bank_question_id)} aria-label={bookmarked.includes(q.bank_question_id)?"Remove bookmark":"Save question"} title={bookmarked.includes(q.bank_question_id)?"Saved":"Save question"} onClick={()=>void toggleBookmark(q.bank_question_id!)}><Bookmark size={19} fill={bookmarked.includes(q.bank_question_id)?"currentColor":"none"} aria-hidden="true"/></button>}<QuestionReportButton key={q.question_id} attemptId={a.id} questionId={q.question_id} position={q.position} compact/></div></div></div>
        {current.meta?.unit&&<p className="rs3-t8-unit">{current.meta.unit}</p>}
       {q.stimulus&&(textOf(q.stimulus)||q.stimulus?.assets?.length>0)&&!parseInlineStimulusTable(textOf(q.prompt),textOf(q.stimulus),q.prompt?.studio_format)&&<div className="rs3-stimulus"><MatchingQuestionText text={textOf(q.stimulus)} format={q.prompt?.studio_format}/>{renderAssets(q.stimulus?.assets)}</div>}
       <MatchingQuestionText text={textOf(q.prompt)||"Question text unavailable"} stimulusText={textOf(q.stimulus)} format={q.prompt?.studio_format} as="h2" className="rs3-stem"/>{renderAssets(q.prompt?.assets)}{parseInlineStimulusTable(textOf(q.prompt),textOf(q.stimulus),q.prompt?.studio_format)&&renderAssets(q.stimulus?.assets)}
       {opts.length>0&&<div className="rs3-options">{opts.map((o,i)=>{const id=optionId(o,i),chosen=hasResponse(q.response)&&chosenIds.includes(id),key=hasKey&&keyIds.includes(id),tone=key?"correct":chosen&&hasKey?"incorrect":undefined;return <div className="rs3-option" data-tone={tone} key={i}><span className="rs3-option-letter">{String.fromCharCode(65+i)}</span><div className="rs3-option-copy">{optionText(o)}{renderAssets(o.assets)}{(chosen||key)&&<span className="rs3-status" data-tone={tone||"neutral"}>{chosen&&key?"Your answer · Correct answer":key?"Correct answer":"Your answer"}</span>}</div></div>})}</div>}
       {opts.length===0?<div className="rs3-answer-summary"><div><b>Your answer:</b> {displayAnswer(q.response,opts)}</div><div><b>Correct answer:</b> {hasKey?displayAnswer(answer,opts):q.evaluation_status==="dropped_award_all"?"Dropped · bonus marks awarded":"Not available"}</div></div>:<Detail label="Answer summary"><div className="rs3-answer-summary"><div><b>Your answer:</b> {displayAnswer(q.response,opts)}</div><div><b>Correct answer:</b> {hasKey?displayAnswer(answer,opts):q.evaluation_status==="dropped_award_all"?"Dropped · bonus marks awarded":"Not available"}</div></div></Detail>}
       {q.corrected_question&&<div className="rs3-stimulus"><b>Original attempt version</b><p>Scoring and response above are based on the question you received.</p></div>}{(explanation||q.explanation?.assets?.length>0)?<div className="rs3-explanation"><h3>Explanation</h3><MatchingQuestionText text={explanation}/>{renderAssets(q.explanation?.assets)}</div>:<Empty>No explanation is available for this question.</Empty>}{q.corrected_question&&<CorrectedQuestionPanel correction={q.corrected_question} renderAssets={renderAssets}/>}
       <div className="rs3-qfooter"><button className="rs3-btn" disabled={currentIndex<=0} onClick={()=>pick(visible[currentIndex-1].q.question_id)}><ArrowLeft size={16}/> Previous</button><button className="rs3-btn rs3-palette-open" onClick={()=>paletteDialog.current?.showModal()} aria-label="Open question navigator"><Grid3X3 size={16}/> {currentIndex+1}/{visible.length}</button><button className="rs3-btn primary" disabled={currentIndex>=visible.length-1} onClick={()=>pick(visible[currentIndex+1].q.question_id)}>Next <ArrowRight size={16}/></button></div>
      </section>
      <aside className="rs3-panel rs3-palette"><h2>Question navigator</h2><small>{currentIndex+1} of {visible.length} matching questions</small>{palette()}</aside>
     </div>})():<Panel title="No matching questions"><Empty>Choose another filter to review questions.</Empty><button className="rs3-btn" onClick={()=>{setFilter("all");setReviewPaper("");setReviewUnit("");setSort("number");setSelected(null)}}>Show all questions</button></Panel>}
   </>}
  </div>}
  <dialog className="rs3-dialog" ref={paletteDialog} aria-label="Question navigator"><div className="rs3-dialog-head"><h2>Question navigator</h2><button className="rs3-btn" onClick={()=>paletteDialog.current?.close()} aria-label="Close navigator"><X size={20}/></button></div>{palette()}</dialog>
  <dialog className="rs3-dialog" ref={imageDialog} aria-label="Question image preview" onClose={()=>setImage(null)}><div className="rs3-dialog-head"><h2>Question image</h2><button className="rs3-btn" onClick={()=>imageDialog.current?.close()} aria-label="Close image"><X size={20}/></button></div><label>Zoom {zoom}% <input type="range" min={100} max={300} step={25} value={zoom} onChange={e=>setZoom(Number(e.target.value))}/></label>{image&&<div className="rs3-image-scroll"><img src={image.src} alt={image.alt} style={{width:zoom+"%"}}/></div>}</dialog>
 </main></PracticeShell>;
}
