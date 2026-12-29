"use client";

import BrandLogo from "@/components/brand/BrandLogo";
import { ArrowUpRight, BookOpen, CalendarDays, ClipboardList, FileStack, LayoutDashboard, LogOut, Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import "./admin-navigation.css";

type Props = { onSignOut?: () => void; compactMenu?: boolean };
const groups = [
  { title: "WORKSPACE", links: [{label:"Overview",href:"/admin", key:"overview", icon:LayoutDashboard}] },
  { title: "ACADEMIC MANAGEMENT", links: [
    {label:"Exam & Syllabus",href:"/admin/exams",key:"syllabus",icon:BookOpen},
    {label:"Exam Cycles & Dates",href:"/admin/exams/cycles",key:"cycles",icon:CalendarDays},
  ]},
  { title: "CONTENT MANAGEMENT", links: [
    {label:"Question Upload",href:"/admin/upload",key:"upload",icon:FileStack},
    {label:"Question Bank",href:"/admin/questions",key:"questions",icon:FileStack},
  ]},
  { title: "ASSESSMENTS", links: [
    {label:"Test Builder",href:"/admin/tests",key:"tests",icon:ClipboardList},
    {label:"Full-Length Tests",href:"/admin/full-length",key:"full-length",icon:FileStack},
  ]},
];

export default function AdminNavigation({onSignOut}:Props){
  const pathname=usePathname();
  const [menuOpen,setMenuOpen]=useState(false);
  const active=pathname==="/admin"?"overview":pathname.startsWith("/admin/upload")?"upload":pathname.startsWith("/admin/questions")?"questions":pathname.startsWith("/admin/full-length")?"full-length":pathname.startsWith("/admin/tests")?"tests":pathname.startsWith("/admin/exams/cycles")?"cycles":pathname.startsWith("/admin/syllabus")||pathname.startsWith("/admin/exams")?"syllabus":"";
  useEffect(()=>{setMenuOpen(false);},[pathname]);
  useEffect(()=>{if(!menuOpen)return;const close=(e:KeyboardEvent)=>{if(e.key==="Escape")setMenuOpen(false);};document.addEventListener("keydown",close);return()=>document.removeEventListener("keydown",close);},[menuOpen]);
  return <aside className={"admin-nav admin-nav-compact admin-studio-nav"+(menuOpen?" menu-open":"")} aria-label="Admin workspace">
    <a className="admin-nav-brand" href="/admin"><BrandLogo tone="dark" size="nav"/><span className="admin-nav-brand-copy"><small>ADMIN STUDIO</small></span></a>
    <button type="button" className="admin-menu-toggle" aria-expanded={menuOpen} aria-label={menuOpen?"Close admin menu":"Open admin menu"} aria-controls="admin-compact-links" onClick={()=>setMenuOpen(v=>!v)}>{menuOpen?<X size={21}/>:<Menu size={21}/>}</button>
    <div className="admin-nav-workspace"><span className="admin-nav-workspace-dot"/><span>Administration</span><b>WORKSPACE</b></div>
    <nav id="admin-compact-links" aria-label="Admin navigation">
      {groups.map(group=><div className="admin-nav-group" key={group.title}><small className="admin-nav-group-title">{group.title}</small>{group.links.map(item=><a key={item.key} href={item.href} onClick={()=>setMenuOpen(false)} className={active===item.key?"active":""} aria-current={active===item.key?"page":undefined}><item.icon className="admin-nav-icon" aria-hidden="true" size={18} strokeWidth={1.8}/><span>{item.label}</span>{active===item.key&&<i/>}</a>)}</div>)}
    </nav>
    <div className="admin-nav-bottom"><a className="admin-nav-student" href="/dashboard"><ArrowUpRight size={16}/> Open student site</a><div className="admin-nav-profile"><span className="admin-nav-avatar">A</span><div><b>Administrator</b><small>Mock Buddy Admin</small></div>{onSignOut&&<button type="button" onClick={onSignOut} aria-label="Sign out" title="Sign out"><LogOut size={16}/></button>}</div></div>
  </aside>;
}
