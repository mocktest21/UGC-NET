"use client";

import BrandLogo from "@/components/brand/BrandLogo";
import { ArrowUpRight, BookOpen, CalendarDays, ClipboardList, FileStack, LayoutDashboard, LogOut, Menu, X, ChevronDown, Flag, Users, Bell, Video, MessageSquare, BarChart3, FileUp, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import "./admin-navigation.css";

type Props = { onSignOut?: () => void; compactMenu?: boolean };
type NavItem = { label:string; key:string; href?:string; icon:LucideIcon };
const groups:{title:string;links:NavItem[]}[] = [
 {title:"WORKSPACE",links:[{label:"Overview",href:"/admin",key:"overview",icon:LayoutDashboard}]},
 {title:"ACADEMIC",links:[{label:"Exam & Syllabus",href:"/admin/exams",key:"syllabus",icon:BookOpen},{label:"Exam Cycles & Dates",href:"/admin/exams/cycles",key:"cycles",icon:CalendarDays}]},
 {title:"CONTENT & TESTS",links:[{label:"Question Upload",href:"/admin/upload",key:"upload",icon:FileUp},{label:"Question Bank",href:"/admin/questions",key:"questions",icon:FileStack},{label:"Question Reports",href:"/admin/question-reports",key:"reports",icon:Flag},{label:"Test Builder",href:"/admin/tests",key:"tests",icon:ClipboardList},{label:"Full-Length Tests",href:"/admin/full-length",key:"full-length",icon:FileStack}]},
 {title:"MANAGEMENT",links:[{label:"Students",href:"/admin/students",key:"students",icon:Users},{label:"Notifications",href:"/admin/notifications",key:"notifications",icon:Bell},{label:"Mentorship",href:"/admin/mentorship",key:"mentorship",icon:Video},{label:"Support & Feedback",href:"/admin/support",key:"support",icon:MessageSquare},{label:"Analytics",href:"/admin/analytics",key:"analytics",icon:BarChart3}]},
];

export default function AdminNavigation({onSignOut}:Props){
 const pathname=usePathname();
 const [menuOpen,setMenuOpen]=useState(false);
 const [collapsed,setCollapsed]=useState<string[]>([]);
 const active=pathname==="/admin"?"overview":pathname.startsWith("/admin/analytics")?"analytics":pathname.startsWith("/admin/support")?"support":pathname.startsWith("/admin/mentorship")?"mentorship":pathname.startsWith("/admin/notifications")?"notifications":pathname.startsWith("/admin/question-reports")?"reports":pathname.startsWith("/admin/students")?"students":pathname.startsWith("/admin/upload")?"upload":pathname.startsWith("/admin/questions")?"questions":pathname.startsWith("/admin/full-length")?"full-length":pathname.startsWith("/admin/tests")?"tests":pathname.startsWith("/admin/exams/cycles")?"cycles":pathname.startsWith("/admin/syllabus")||pathname.startsWith("/admin/exams")?"syllabus":"";
 useEffect(()=>{setMenuOpen(false);},[pathname]);
 useEffect(()=>{if(!menuOpen)return;const close=(e:KeyboardEvent)=>{if(e.key==="Escape")setMenuOpen(false);};document.addEventListener("keydown",close);return()=>document.removeEventListener("keydown",close);},[menuOpen]);
 return <aside className={"admin-nav admin-nav-compact admin-studio-nav admin-command-nav"+(menuOpen?" menu-open":"")} aria-label="Admin workspace">
  <Link className="admin-nav-brand" href="/admin"><BrandLogo tone="dark" size="nav"/><span className="admin-nav-brand-copy"><small>ADMIN STUDIO</small></span></Link>
  <button type="button" className="admin-menu-toggle" aria-expanded={menuOpen} aria-label={menuOpen?"Close admin menu":"Open admin menu"} aria-controls="admin-compact-links" onClick={()=>setMenuOpen(v=>!v)}>{menuOpen?<X size={21}/>:<Menu size={21}/>}</button>
  <nav id="admin-compact-links" aria-label="Admin navigation">
   {groups.map((group,index)=>{const open=!collapsed.includes(group.title);return <div className="admin-nav-group" key={group.title}>
    <button type="button" className="admin-command-group" aria-expanded={open} aria-controls={"admin-group-"+index} onClick={()=>setCollapsed(old=>old.includes(group.title)?old.filter(v=>v!==group.title):[...old,group.title])}><span>{group.title}</span><ChevronDown size={13} className={open?"":"closed"} aria-hidden="true"/></button>
    <div className="admin-command-links" id={"admin-group-"+index} hidden={!open}>{group.links.map(item=>item.href?<Link key={item.key} href={item.href} onClick={()=>setMenuOpen(false)} className={active===item.key?"active":""} aria-current={active===item.key?"page":undefined}><item.icon className="admin-nav-icon" aria-hidden="true" size={17} strokeWidth={1.8}/><span>{item.label}</span>{active===item.key&&<i/>}</Link>:<span key={item.key} className="admin-command-pending" aria-disabled="true" title="Frontend integration pending"><item.icon className="admin-nav-icon" aria-hidden="true" size={17}/><span>{item.label}</span><small>Pending</small></span>)}</div>
   </div>})}
  </nav>
  <div className="admin-nav-bottom"><Link className="admin-nav-student" href="/dashboard"><ArrowUpRight size={16}/> Open student site</Link><div className="admin-nav-profile"><span className="admin-nav-avatar">A</span><div><b>Administrator</b><small>Mock Buddy Admin</small></div>{onSignOut&&<button type="button" onClick={onSignOut} aria-label="Sign out" title="Sign out"><LogOut size={16}/></button>}</div></div>
 </aside>;
}
