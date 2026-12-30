"use client";

import Link from "next/link";
import {useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import {Activity, ArrowUpRight, BadgeCheck, BookOpen, CalendarDays, ChevronRight, ClipboardList, FileUp, Flag, Megaphone, MessageSquare, RefreshCw, Ticket, UserPlus, Users, Wallet, type LucideIcon} from "lucide-react";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import AdminNavigation from "./AdminNavigation";
import "./admin-command-centre.css";

type Overview={registered_students:number;active_students:number;paid_students:number;total_revenue_paise:number;question_bank:number;tests_attempted:number};
type Attention={pending_question_reports:number;open_support_tickets:number;new_feedback:number;upcoming_mentorship_platform_wide:number;low_coverage_units:number};
type Snapshot={overview:Overview;needs_attention:Attention};
type ImportRecord={id:string;source_filename:string|null;status:string;total_rows:number;error_rows:number;created_at:string};
type LiveRecord={id:string;title:string;starts_at:string|null};
const number=(v:number|null|undefined)=>typeof v==="number"&&Number.isFinite(v)?v.toLocaleString("en-IN"):"—";
const money=(v:number|null|undefined)=>typeof v==="number"&&Number.isFinite(v)?new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2,minimumFractionDigits:0}).format(v/100):"—";
const dateLabel=(v:string|null)=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"}).format(new Date(v))+" IST":"Date unavailable";
const actions:{title:string;Icon:LucideIcon;href?:string}[]=[{title:"Upload questions",Icon:FileUp,href:"/admin/upload"},{title:"Create test",Icon:ClipboardList,href:"/admin/tests"},{title:"New announcement",Icon:Megaphone,href:"/admin/notifications?new=1"},{title:"Add mentor",Icon:UserPlus,href:"/admin/mentorship?new=1"}];

export default function AdminDashboardPage(){
 const router=useRouter();
 const [loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false),[allowed,setAllowed]=useState(false);
 const [adminName,setAdminName]=useState("Administrator"),[snapshot,setSnapshot]=useState<Snapshot|null>(null),[review,setReview]=useState<number|null>(null);
 const [imports,setImports]=useState<ImportRecord[]|null>(null),[live,setLive]=useState<LiveRecord[]|null>(null);
 const [error,setError]=useState(""),[refreshKey,setRefreshKey]=useState(0),[updated,setUpdated]=useState<string|null>(null);
 useEffect(()=>{
  let active=true;
  async function load(){
   try{
    const db=createSupabaseBrowserClient();
    const {data,error:authError}=await db.auth.getUser();
    if(!active)return;
    if(authError||!data.user){setAllowed(false);setSnapshot(null);setReview(null);setImports(null);setLive(null);router.replace("/admin/login");return;}
    if(data.user.app_metadata?.role!=="admin"){setAllowed(false);setSnapshot(null);setReview(null);setImports(null);setLive(null);return;}
    setAllowed(true);setAdminName(String(data.user.user_metadata?.full_name||"Administrator").trim().split(/\s+/)[0]||"Administrator");
    setError("");
    const now=new Date().toISOString();
    const [stats,reviewResult,importResult,liveResult]=await Promise.all([
      db.rpc("admin_business_analytics"),
      db.from("questions").select("id",{count:"exact",head:true}).eq("status","in_review"),
      db.from("question_import_batches").select("id,source_filename,status,total_rows,error_rows,created_at").order("created_at",{ascending:false}).limit(4),
      db.from("tests").select("id,title,starts_at").eq("mode","live").eq("status","published").gt("starts_at",now).order("starts_at",{ascending:true}).limit(4)
    ]);
    if(!active)return;
    const valid=!stats.error&&stats.data&&typeof stats.data==="object"&&stats.data.overview&&stats.data.needs_attention;
    setSnapshot(valid?stats.data as Snapshot:null);
    setReview(reviewResult.error?null:reviewResult.count);
    setImports(importResult.error?null:(importResult.data||[]) as ImportRecord[]);
    setLive(liveResult.error?null:(liveResult.data||[]) as LiveRecord[]);
    if(!valid||reviewResult.error||importResult.error||liveResult.error)setError("Some dashboard data is unavailable. Retry using Refresh.");
    setUpdated(new Date().toISOString());
   }catch{
    if(active){setSnapshot(null);setReview(null);setImports(null);setLive(null);setError("Dashboard could not be loaded. Please try again.");}
   }finally{if(active){setLoading(false);setRefreshing(false);}}
  }
  void load();return()=>{active=false;};
 },[router,refreshKey]);
 function refresh(){if(refreshing)return;setRefreshing(true);setRefreshKey(v=>v+1);}
 async function signOut(){try{const {error:signOutError}=await createSupabaseBrowserClient().auth.signOut();if(signOutError)throw signOutError;router.replace("/admin/login");}catch{setError("Sign out failed. Please try again.");}}
 if(loading)return <MockMasterLoading variant="admin" title="Preparing your admin workspace"/>;
 if(!allowed)return <main className="cmd-access"><section><h1>Administrator access required</h1><p>{error||"This workspace is restricted to authorised Mock Buddy administrators."}</p><Link href="/admin/login">Go to admin login</Link><Link href="/dashboard">Return to student dashboard</Link></section></main>;
 const overview=snapshot?.overview,attention=snapshot?.needs_attention;
 const metrics=[{title:"Total students",value:number(overview?.registered_students),Icon:Users},{title:"Active students",value:number(overview?.active_students),Icon:Activity},{title:"Paid students",value:number(overview?.paid_students),Icon:BadgeCheck},{title:"Total revenue",value:money(overview?.total_revenue_paise),Icon:Wallet},{title:"Question bank",value:number(overview?.question_bank),Icon:BookOpen},{title:"Tests attempted",value:number(overview?.tests_attempted),Icon:ClipboardList}];
 const tasks:{title:string;value:number|null|undefined;Icon:LucideIcon;href?:string}[]=[
 {title:"Questions in review",value:review,Icon:BookOpen,href:"/admin/questions"},
 {title:"Question reports",value:attention?.pending_question_reports,Icon:Flag,href:"/admin/question-reports"},
 {title:"Open support tickets",value:attention?.open_support_tickets,Icon:Ticket,href:"/admin/support"},
 {title:"New feedback",value:attention?.new_feedback,Icon:MessageSquare,href:"/admin/support?tab=feedback"},
 {title:"Upcoming mentorship",value:attention?.upcoming_mentorship_platform_wide,Icon:CalendarDays,href:"/admin/mentorship"},
 {title:"Low coverage units",value:attention?.low_coverage_units,Icon:BookOpen,href:"/admin/exams"}
 ];
 return <main className="aw-shell cmd-shell">
  <AdminNavigation onSignOut={()=>void signOut()}/>
  <header className="cmd-header"><div><small>Workspace / Overview</small><h1>Overview</h1></div><div className="cmd-header-actions"><button className="cmd-refresh" type="button" disabled={refreshing} onClick={refresh} aria-label="Refresh dashboard"><RefreshCw size={16} className={refreshing?"cmd-spinning":""}/><span>{refreshing?"Refreshing":"Refresh"}</span></button><div className="cmd-profile"><span>{adminName[0]?.toUpperCase()||"A"}</span><div><b>{adminName}</b><small>Administrator</small></div></div></div></header>
  <div className="cmd-content" aria-busy={refreshing}>
   {error&&<div className="cmd-error" role="status">{error}</div>}
   <section aria-labelledby="cmd-snapshot"><div className="cmd-heading"><h2 id="cmd-snapshot">Platform snapshot</h2><Link href="/admin/analytics">View analytics <ChevronRight size={14}/></Link><span>All time{updated?" · Checked "+dateLabel(updated):""}</span></div><div className="cmd-metrics">
    {metrics.map(({title,value,Icon})=><article key={title} className="cmd-metric"><div><span>{title}</span><Icon size={17} aria-hidden="true"/></div><strong title={value}>{value}</strong></article>)}
   </div><p className="cmd-note">Active: students with recorded practice or feature activity. Revenue: gross verified collections.</p></section>
   <section aria-labelledby="cmd-quick"><div className="cmd-heading"><h2 id="cmd-quick">Quick actions</h2></div><div className="cmd-actions">{actions.map(({title,Icon,href},index)=>href?<Link key={title} href={href} className={"cmd-action"+(index===0?" primary":"")}><Icon size={17}/><span>{title}</span><ArrowUpRight size={14} className="cmd-action-arrow"/></Link>:<button key={title} className="cmd-action" type="button" disabled title="Frontend integration pending"><Icon size={17}/><span>{title}</span><small>Pending</small></button>)}</div></section>
   <div className="cmd-workspace">
    <section className="cmd-panel"><div className="cmd-panel-head"><h2>Needs attention</h2><small>Current workload</small></div><div className="cmd-task-list">{tasks.map(({title,value,Icon,href})=>{const body=<><Icon size={17} aria-hidden="true"/><span>{title}</span><strong className={typeof value==="number"&&value>0?"cmd-attention":""}>{number(value)}</strong>{href?<ChevronRight size={15}/>:<small>UI pending</small>}</>;return href?<Link key={title} className="cmd-task" href={href}>{body}</Link>:<div key={title} className="cmd-task">{body}</div>;})}</div></section>
    <div className="cmd-side">
     <section className="cmd-panel"><div className="cmd-panel-head"><h2>Upcoming live tests</h2><Link href="/admin/tests">Test builder <ChevronRight size={14}/></Link></div>{live===null?<p className="cmd-empty">Schedule unavailable.</p>:live.length?<div className="cmd-records">{live.map(t=><div key={t.id}><div><b>{t.title||"Live test"}</b><small>{dateLabel(t.starts_at)}</small></div><span>Scheduled</span></div>)}</div>:<p className="cmd-empty">No upcoming published live tests.</p>}</section>
     <section className="cmd-panel"><div className="cmd-panel-head"><h2>Recent imports</h2><Link href="/admin/upload">Upload studio <ChevronRight size={14}/></Link></div>{imports===null?<p className="cmd-empty">Import records unavailable.</p>:imports.length?<div className="cmd-records">{imports.map(b=><div key={b.id}><div><b>{b.source_filename||"Import batch"}</b><small>{number(b.total_rows)} rows · {number(b.error_rows)} errors · {dateLabel(b.created_at)}</small></div><span>{b.status.replaceAll("_"," ")}</span></div>)}</div>:<p className="cmd-empty">No recent import batches.</p>}</section>
    </div>
   </div>
  </div>
 </main>;
}
