"use client";
import BrandLogo from "@/components/brand/BrandLogo";


import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import "./admin-workspace.css";
import AdminNavigation from "./AdminNavigation";

type Counts = { questions:number|null; approved:number|null; drafts:number|null; imports:number|null; tests:number|null; students:number|null };
const modules = [
  { title:"Question Bank", description:"Upload, classify, review and approve questions.", href:"/admin/questions", icon:"▦", status:"Available" },
  { title:"Full-Length Tests", description:"Prepare and validate complete UGC NET mock exams.", href:"/admin/full-length", icon:"▣", status:"Available" },
  { title:"Test Builder", description:"Create practice tests and schedule live examinations.", href:"/admin/tests", icon:"▤", status:"Available" },
  { title:"Student Management", description:"View registrations, profiles and exam preferences.", href:"#", icon:"♙", status:"Coming next" },
  { title:"Analytics & Reports", description:"Monitor attempts, scores and question performance.", href:"#", icon:"⌁", status:"Coming next" },
  { title:"Exam & Syllabus", description:"Configure exams, stages, papers, sections, subjects and topics.", href:"/admin/exams", icon:"☷", status:"Available" },
  { title:"Exam Cycles & Dates", description:"Manage examination cycles and scoped schedules.", href:"/admin/exams/cycles", icon:"◷", status:"Available" },
];

export default function AdminDashboardPage(){
  const router=useRouter();
  const [supabase]=useState(() => (typeof window === "undefined" ? null : createSupabaseBrowserClient()) as ReturnType<typeof createSupabaseBrowserClient>);
  const [loading,setLoading]=useState(true);
  const [isAdmin,setIsAdmin]=useState(false);
  const [adminName,setAdminName]=useState("Administrator");
  const [counts,setCounts]=useState<Counts>({questions:null,approved:null,drafts:null,imports:null,tests:null,students:null});
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    async function load(){
      const {data,error:authError}=await supabase.auth.getUser();
      if(!active)return;
      if(authError||!data.user){router.replace("/admin/login");return;}
      if(data.user.app_metadata?.role!=="admin"){setIsAdmin(false);setLoading(false);return;}
      setIsAdmin(true);
      const fullName=String(data.user.user_metadata?.full_name||"Administrator");
      setAdminName(fullName.trim().split(/\s+/)[0]||"Administrator");
      const [allQ,approvedQ,draftQ,importsQ,testsQ,studentsQ]=await Promise.all([
        supabase.from("questions").select("id",{count:"exact",head:true}),
        supabase.from("questions").select("id",{count:"exact",head:true}).eq("status","approved"),
        supabase.from("questions").select("id",{count:"exact",head:true}).eq("status","draft"),
        supabase.from("question_import_batches").select("id",{count:"exact",head:true}),
        supabase.from("tests").select("id",{count:"exact",head:true}),
        supabase.from("profiles").select("id",{count:"exact",head:true}),
      ]);
      if(!active)return;
      const failed=[allQ,approvedQ,draftQ,importsQ,testsQ,studentsQ].find(x=>x.error);
      if(failed?.error)setError(failed.error.message);
      setCounts({questions:allQ.error?null:allQ.count,approved:approvedQ.error?null:approvedQ.count,drafts:draftQ.error?null:draftQ.count,imports:importsQ.error?null:importsQ.count,tests:testsQ.error?null:testsQ.count,students:studentsQ.error?null:studentsQ.count});
      setLoading(false);
    }
    void load();
    return()=>{active=false;};
  },[router,supabase]);

  async function signOut(){await supabase.auth.signOut();router.replace("/login");}

  if(loading)return <MockMasterLoading variant="admin" title="Preparing your admin workspace"/>;
  if(!isAdmin)return <main className="aw-state"><section style={{maxWidth:480,margin:"12vh auto",padding:32,background:"#fff",borderRadius:18,textAlign:"center"}}><BrandLogo size="wide"/><h1>Administrator access required</h1><p>This workspace is restricted to authorised Mock Buddy administrators. Sign in with your administrator account to continue.</p><div style={{display:"flex",gap:10,justifyContent:"center",flexWrap:"wrap",marginTop:20}}><button onClick={async()=>{await supabase.auth.signOut();router.replace("/admin/login");}}>Go to admin login</button><button onClick={()=>router.replace("/dashboard")}>Return to student dashboard</button></div></section></main>;
  return (
    <main className="aw-shell">
      <section className="aw-main">
        <AdminNavigation onSignOut={signOut}/>
        <header className="aw-topbar"><div><span className="aw-breadcrumb">Mock Buddy / Admin</span><h1>Admin overview</h1></div><div className="aw-user"><span>{adminName.slice(0,1).toUpperCase()}</span><div><b>{adminName}</b><small>Administrator</small></div></div></header>
        <div className="aw-content">
          <section className="aw-welcome"><div><span>CONTROL CENTRE</span><h2>Welcome back, {adminName}.</h2><p>Manage your question content, imports and examination operations from one place.</p></div></section>

          {error&&<div className="aw-warning">Some dashboard counts could not be loaded: {error}</div>}
          <div className="aw-section-heading"><div><h2>Platform snapshot</h2><p>Live counts from your Mock Buddy database.</p></div><span>{error?"Some counts unavailable":"Live counts"}</span></div>
          <section className="aw-stats">
            <article><span className="aw-stat-icon blue">▦</span><div><small>Total questions</small><b>{counts.questions?.toLocaleString()??"—"}</b><em>Across all subjects</em></div></article>
            <article><span className="aw-stat-icon green">✓</span><div><small>Approved questions</small><b>{counts.approved?.toLocaleString()??"—"}</b><em>Eligible for practice</em></div></article>
            <article><span className="aw-stat-icon amber">◷</span><div><small>Draft questions</small><b>{counts.drafts?.toLocaleString()??"—"}</b><em>Awaiting review</em></div></article>
            <article><span className="aw-stat-icon violet">⇧</span><div><small>Import batches</small><b>{counts.imports?.toLocaleString()??"—"}</b><em>Uploaded workbooks</em></div></article>
            <article><span className="aw-stat-icon slate">▤</span><div><small>Tests created</small><b>{counts.tests?.toLocaleString()??"—"}</b><em>Practice and live tests</em></div></article>
            <article><span className="aw-stat-icon rose">♙</span><div><small>Registered students</small><b>{counts.students?.toLocaleString()??"—"}</b><em>Student profiles</em></div></article>
          </section>
          <div className="aw-section-heading aw-modules-heading"><div><h2>Workspace modules</h2><p>Choose the task you want to manage.</p></div></div>
          <section className="aw-modules aw-active-modules" aria-label="Available admin modules">{modules.filter(m=>m.status==="Available").sort((a,b)=>["Exam & Syllabus","Exam Cycles & Dates","Question Bank","Test Builder","Full-Length Tests"].indexOf(a.title)-["Exam & Syllabus","Exam Cycles & Dates","Question Bank","Test Builder","Full-Length Tests"].indexOf(b.title)).map(m=><article className="aw-module" key={m.title}><div className="aw-module-top"><span aria-hidden="true">{m.icon}</span><small className="ready">Available</small></div><h3>{m.title}</h3><p>{m.description}</p><a href={m.href} aria-label={`Open ${m.title}`}>Open workspace <b aria-hidden="true">→</b></a></article>)}</section>
          <div className="aw-section-heading aw-modules-heading"><div><h2>Planned modules</h2><p>These workspaces are not enabled yet.</p></div></div>
          <section className="aw-modules aw-planned-modules" aria-label="Planned admin modules">{modules.filter(m=>m.status!=="Available").map(m=><article className="aw-module planned" key={m.title}><div className="aw-module-top"><span aria-hidden="true">{m.icon}</span><small>Coming next</small></div><h3>{m.title}</h3><p>{m.description}</p><span className="aw-planned-label">In development</span></article>)}</section>
          <footer className="aw-footer">Mock Buddy Administration <span>A Buddy for Every Attempt.</span></footer>
        </div>
      </section>
    </main>
  );
}
