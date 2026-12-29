"use client";

import BrandLogo from "@/components/brand/BrandLogo";
import Link from "next/link";
import {useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import {ArrowRight,ArrowUpRight,BookOpen,CalendarDays,CheckCircle2,ChevronRight,ClipboardList,FileStack,FileUp,RefreshCw,Users,Clock3,Radio,ShieldCheck} from "lucide-react";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import "./admin-workspace.css";
import AdminNavigation from "./AdminNavigation";

type Counts={questions:number|null;approved:number|null;drafts:number|null;review:number|null;imports:number|null;importReview:number|null;tests:number|null;students:number|null;upcoming:number|null};
type ImportRecord={id:string;source_filename:string|null;status:string;total_rows:number;error_rows:number;created_at:string};
type LiveRecord={id:string;title:string;starts_at:string|null;ends_at:string|null};
const emptyCounts:Counts={questions:null,approved:null,drafts:null,review:null,imports:null,importReview:null,tests:null,students:null,upcoming:null};
const fmt=(n:number|null|undefined)=>n==null?"—":n.toLocaleString("en-IN");
const dateLabel=(v:string|null)=>{if(!v||!Number.isFinite(Date.parse(v)))return "Date unavailable";return new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"}).format(new Date(v))+" IST"};
const modules=[
 {title:"Exam & Syllabus",desc:"Exam patterns, subjects, units and topics",href:"/admin/exams",Icon:BookOpen},
 {title:"Exam Cycles & Dates",desc:"Manage exam cycles and schedules",href:"/admin/exams/cycles",Icon:CalendarDays},
 {title:"Question Bank",desc:"Import, classify and review questions",href:"/admin/questions",Icon:FileStack},
 {title:"Test Builder",desc:"Create practice tests and live exams",href:"/admin/tests",Icon:ClipboardList},
 {title:"Full-Length Tests",desc:"Prepare fixed 150-question mocks",href:"/admin/full-length",Icon:FileStack},
];
const quick=[
 {title:"Question Bank",desc:"Upload & review",href:"/admin/questions",Icon:FileUp,tone:"indigo"},
 {title:"Create a test",desc:"Practice or live",href:"/admin/tests",Icon:ClipboardList,tone:"green"},
 {title:"Manage exams",desc:"Academic setup",href:"/admin/exams",Icon:BookOpen,tone:"blue"},
 {title:"Full-length mock",desc:"Excel-based creation",href:"/admin/full-length",Icon:FileStack,tone:"violet"},
];

export default function AdminDashboardPage(){
 const router=useRouter();
 const [supabase]=useState(()=>typeof window==="undefined"?null:createSupabaseBrowserClient());
 const [loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false),[isAdmin,setIsAdmin]=useState(false),[adminName,setAdminName]=useState("Administrator");
 const [counts,setCounts]=useState<Counts>(emptyCounts),[imports,setImports]=useState<ImportRecord[]|null>(null),[live,setLive]=useState<LiveRecord[]|null>(null);
 const [error,setError]=useState(""),[refreshKey,setRefreshKey]=useState(0),[updated,setUpdated]=useState<string|null>(null);
 useEffect(()=>{
  if(!supabase)return;
  let active=true;
  async function load(){
   try{
    const db=supabase!;
    const {data,error:authError}=await db.auth.getUser();
    if(!active)return;
    if(authError||!data.user){setIsAdmin(false);router.replace("/admin/login");return;}
    if(data.user.app_metadata?.role!=="admin"){setIsAdmin(false);setCounts(emptyCounts);setImports(null);setLive(null);return;}
    setIsAdmin(true);setAdminName(String(data.user.user_metadata?.full_name||"Administrator").trim().split(/\s+/)[0]||"Administrator");
    setError("");
    const now=new Date().toISOString();
    const [allQ,approvedQ,draftQ,reviewQ,importsQ,importReviewQ,testsQ,profilesQ,liveCountQ,recentImportsQ,liveListQ]=await Promise.all([
      db.from("questions").select("id",{count:"exact",head:true}),
      db.from("questions").select("id",{count:"exact",head:true}).eq("status","approved"),
      db.from("questions").select("id",{count:"exact",head:true}).eq("status","draft"),
      db.from("questions").select("id",{count:"exact",head:true}).eq("status","in_review"),
      db.from("question_import_batches").select("id",{count:"exact",head:true}),
      db.from("question_import_batches").select("id",{count:"exact",head:true}).eq("status","needs_review"),
      db.from("tests").select("id",{count:"exact",head:true}),
      db.from("profiles").select("id",{count:"exact",head:true}),
      db.from("tests").select("id",{count:"exact",head:true}).eq("mode","live").eq("status","published").gt("starts_at",now),
      db.from("question_import_batches").select("id,source_filename,status,total_rows,error_rows,created_at").order("created_at",{ascending:false}).limit(4),
      db.from("tests").select("id,title,starts_at,ends_at").eq("mode","live").eq("status","published").gt("starts_at",now).order("starts_at",{ascending:true}).limit(4)
    ]);
    if(!active)return;
    const count=(r:{error:unknown;count:number|null})=>r.error?null:r.count;
    setCounts({questions:count(allQ),approved:count(approvedQ),drafts:count(draftQ),review:count(reviewQ),imports:count(importsQ),importReview:count(importReviewQ),tests:count(testsQ),students:count(profilesQ),upcoming:count(liveCountQ)});
    setImports(recentImportsQ.error?null:(recentImportsQ.data||[]) as ImportRecord[]);
    setLive(liveListQ.error?null:(liveListQ.data||[]) as LiveRecord[]);
    if([allQ,approvedQ,draftQ,reviewQ,importsQ,importReviewQ,testsQ,profilesQ,liveCountQ,recentImportsQ,liveListQ].some(r=>r.error))setError("Some dashboard data could not be loaded. Unavailable values are shown as —.");
    setUpdated(new Date().toISOString());
   }catch{
    if(active){setCounts(emptyCounts);setImports(null);setLive(null);setError("Could not refresh the admin overview. Please try again.");}
   }finally{if(active){setLoading(false);setRefreshing(false);}}
  }
  void load();return()=>{active=false};
 },[router,supabase,refreshKey]);

 async function signOut(){if(!supabase)return;const {error}=await supabase.auth.signOut();if(error){setError("Sign out failed. Please try again.");return;}router.replace("/admin/login");}
 function refresh(){if(refreshing)return;setRefreshing(true);setRefreshKey(v=>v+1);}
 if(loading)return <MockMasterLoading variant="admin" title="Preparing your admin workspace"/>;
 if(!isAdmin)return <main className="aw-state"><section style={{maxWidth:480,margin:"12vh auto",padding:32,background:"#fff",borderRadius:18,textAlign:"center"}}><BrandLogo size="wide"/><h1>Administrator access required</h1><p>This workspace is restricted to authorised Mock Buddy administrators.</p><div style={{display:"flex",gap:10,justifyContent:"center",flexWrap:"wrap",marginTop:20}}><button onClick={()=>router.replace("/admin/login")}>Go to admin login</button><button onClick={()=>router.replace("/dashboard")}>Return to student dashboard</button></div></section></main>;
 const metrics=[
  {label:"Total questions",value:counts.questions,sub:"All question records",tone:"indigo",Icon:FileStack},
  {label:"Approved",value:counts.approved,sub:"Approved question bank",tone:"green",Icon:CheckCircle2},
  {label:"Drafts",value:counts.drafts,sub:"Not yet in review",tone:"amber",Icon:FileStack},
  {label:"In review",value:counts.review,sub:"Awaiting approval",tone:"violet",Icon:Clock3},
  {label:"Test records",value:counts.tests,sub:"All test types",tone:"blue",Icon:ClipboardList},
  {label:"User profiles",value:counts.students,sub:"Includes admin accounts",tone:"rose",Icon:Users},
 ];
 const tasks=[
  {title:"Draft questions",sub:"Prepare for review",value:counts.drafts,href:"/admin/questions",Icon:FileStack,tone:"amber"},
  {title:"Questions in review",sub:"Check and approve",value:counts.review,href:"/admin/questions",Icon:CheckCircle2,tone:"indigo"},
  {title:"Imports needing review",sub:"Open import workspace",value:counts.importReview,href:"/admin/questions",Icon:FileUp,tone:"amber"},
  {title:"Upcoming live tests",sub:"Published · future start",value:counts.upcoming,href:"/admin/tests",Icon:Radio,tone:"green"},
 ];
 return <main className="aw-shell aw-v2"><section className="aw-main">
  <AdminNavigation onSignOut={()=>void signOut()}/>
  <header className="aw-topbar aw2-topbar"><div><span className="aw-breadcrumb">Mock Buddy / Admin</span><h1>Admin overview</h1></div><div className="aw2-top-actions"><button type="button" className="aw2-refresh" onClick={refresh} disabled={refreshing} aria-label="Refresh dashboard"><RefreshCw size={16}/><span>{refreshing?"Refreshing":"Refresh"}</span></button><div className="aw-user"><span>{adminName.slice(0,1).toUpperCase()}</span><div><b>{adminName}</b><small>Administrator</small></div></div></div></header>
  <div className="aw2-content" aria-busy={refreshing}>
   <section className="aw2-hero"><div><span className="aw2-kicker">ADMIN CONTROL CENTRE</span><h2>Welcome back, {adminName}.</h2><p>Manage content, assessments and academic operations.</p></div><Link className="aw2-hero-link" href="/admin/questions"><FileUp size={17}/> Question Bank <ArrowRight size={15}/></Link></section>
   {error&&<div className="aw-warning" role="status" style={{marginTop:0}}>{error}</div>}
   <section className="aw2-section"><div className="aw2-section-head"><h2>Platform snapshot</h2><small>{refreshing?"Refreshing…":updated?"Last checked "+dateLabel(updated):"Database counts"}</small></div>
    <div className="aw2-metrics">{metrics.map(({label,value,sub,tone,Icon})=><article key={label} className="aw2-metric" data-tone={tone}><small>{label}</small><strong>{fmt(value)}</strong><span><Icon size={17} aria-hidden="true"/></span><em>{sub}</em></article>)}</div>
   </section>
   <div className="aw2-operations">
    <section className="aw2-panel"><div className="aw2-panel-head"><div><h2>Action centre</h2><small>Work that needs your attention</small></div><ShieldCheck size={19} color="#4338ca" aria-hidden="true"/></div><div className="aw2-task-list">{tasks.map(({title,sub,value,href,Icon,tone})=><Link key={title} href={href} className="aw2-task" data-tone={tone}><i><Icon size={17} aria-hidden="true"/></i><div><b>{title}</b><small>{sub}</small></div><strong>{fmt(value)}</strong><ChevronRight size={14} aria-hidden="true"/></Link>)}</div></section>
    <section className="aw2-panel"><div className="aw2-panel-head"><div><h2>Quick actions</h2><small>Jump to an existing workspace</small></div><ArrowUpRight size={19} color="#4338ca" aria-hidden="true"/></div><div className="aw2-quick-grid">{quick.map(({title,desc,href,Icon,tone})=><Link key={title} href={href} className="aw2-quick" data-tone={tone}><span className="aw2-quick-icon"><Icon size={17}/></span><div><b>{title}</b><small>{desc}</small></div><ArrowUpRight size={13} aria-hidden="true"/></Link>)}</div></section>
   </div>
   <div className="aw2-operations">
    <section className="aw2-panel"><div className="aw2-panel-head"><div><h2>Recent import batches</h2><small>{fmt(counts.imports)} total recorded batches</small></div><Link className="aw2-text-link" href="/admin/questions">Question Bank <ChevronRight size={13}/></Link></div>{imports===null?<p className="aw2-empty">Import records unavailable.</p>:imports.length?<div className="aw2-record-list">{imports.map(b=><div key={b.id} className="aw2-record"><div><b>{b.source_filename||"Import batch"}</b><small>{fmt(b.total_rows)} rows · {fmt(b.error_rows)} errors · {dateLabel(b.created_at)}</small></div><span>{b.status.replaceAll("_"," ")}</span></div>)}</div>:<p className="aw2-empty">No import batches recorded.</p>}</section>
    <section className="aw2-panel"><div className="aw2-panel-head"><div><h2>Upcoming live tests</h2><small>Published tests with future start times</small></div><Link href="/admin/tests" className="aw2-text-link">Test Builder <ChevronRight size={13}/></Link></div>{live===null?<p className="aw2-empty">Live test schedule unavailable.</p>:live.length?<div className="aw2-record-list">{live.map(t=><div key={t.id} className="aw2-record"><div><b>{t.title||"Live test"}</b><small>{dateLabel(t.starts_at)}</small></div><span>Scheduled</span></div>)}</div>:<p className="aw2-empty">No upcoming published live tests.</p>}</section>
   </div>
   <section className="aw2-section"><div className="aw2-section-head"><h2>Workspace modules</h2><small>Manage academic and assessment operations</small></div><div className="aw2-workspace-grid">{modules.map(({title,desc,href,Icon})=><Link key={title} href={href} className="aw2-module"><span className="aw2-module-head"><span className="aw2-module-icon"><Icon size={18}/></span><ArrowUpRight size={15}/></span><h3>{title}</h3><p>{desc}</p></Link>)}</div></section>
   <div className="aw2-planned"><strong>Planned · not enabled</strong><span>Student Management</span><span>Analytics & Reports</span><span>Mentorship Management</span></div>
   <footer className="aw2-footer"><span>Mock Buddy Administration</span><span>Admin Studio</span></footer>
  </div>
 </section></main>;
}
