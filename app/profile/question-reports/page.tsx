"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {ArrowLeft,Flag,RefreshCw} from "lucide-react";
import StudentWorkspaceHeader from "@/components/navigation/StudentWorkspaceHeader";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import {reasonLabel,statusLabel} from "@/components/question-report/report-labels";
import "./history.css";
type Report={report_id:string;reason:string;description:string|null;attempt_id:string;test_question_id:string;created_at:string;status:string;notice_id:string|null;notice:string|null;read_at:string|null};
const date=(s:string)=>new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeZone:"Asia/Kolkata"}).format(new Date(s));
export default function ReportHistory(){const [rows,setRows]=useState<Report[]>([]),[page,setPage]=useState(1),[revision,setRevision]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(""),[reading,setReading]=useState("");
 useEffect(()=>{let active=true;setLoading(true);setError("");async function load(){try{const r=await createSupabaseBrowserClient().rpc("student_question_report_history",{p_page:page});if(!active)return;if(r.error||!Array.isArray(r.data))throw Error();setRows(r.data);}catch{if(active){setRows([]);setError("Could not load your reports. Please sign in and try again.");}}finally{if(active)setLoading(false);}}void load();return()=>{active=false;};},[page,revision]);
 async function mark(r:Report){if(!r.notice_id||reading)return;setReading(r.notice_id);try{const x=await createSupabaseBrowserClient().rpc("student_question_report_mark_read",{p_notice_id:r.notice_id});if(x.error||x.data!==true)throw Error();setRows(old=>old.map(v=>v.report_id===r.report_id?{...v,read_at:new Date().toISOString()}:v));}catch{setError("Could not mark this update as read.");}finally{setReading("");}}
 return <><StudentWorkspaceHeader/><main className="mb-report-history"><Link href="/profile"><ArrowLeft size={16}/> Back to profile</Link><header><div><h1>My Question Reports</h1><p>Track the questions you have reported.</p></div><button onClick={()=>setRevision(v=>v+1)} disabled={loading} aria-label="Refresh reports"><RefreshCw size={18}/></button></header>{error&&<p role="alert">{error}</p>}{loading?<p>Loading reports…</p>:rows.length?rows.map(r=><article key={r.report_id}><div><Flag size={17}/><strong>{reasonLabel(r.reason)}</strong><span data-status={r.status}>{statusLabel(r.status)}</span></div><small>{date(r.created_at)}</small>{r.description&&<p>{r.description}</p>}{r.notice&&<section><p>{r.notice}</p>{!r.read_at&&<button disabled={!!reading} onClick={()=>void mark(r)}>Mark as read</button>}</section>}</article>):<article><p>No reports on this page.</p></article>}<footer><button disabled={page===1||loading} onClick={()=>setPage(v=>v-1)}>Previous</button><span>Page {page}</span><button disabled={rows.length<50||loading} onClick={()=>setPage(v=>v+1)}>Next</button></footer></main></>;
}
