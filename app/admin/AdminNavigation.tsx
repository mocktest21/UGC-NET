"use client";
import BrandLogo from "@/components/brand/BrandLogo";


import { useState } from "react";
import { usePathname } from "next/navigation";
import "./admin-navigation.css";

type Props = { onSignOut?: () => void; compactMenu?: boolean };

const groups = [
  { title: "WORKSPACE", links: [
    { label: "Overview", href: "/admin", key: "overview", icon: "⌂" },
  ]},
  { title: "CONTENT", links: [
    { label: "Question Bank", href: "/admin/questions", key: "questions", icon: "▤" },
    { label: "Exam & Syllabus", href: "/admin/exams", key: "syllabus", icon: "▦" },
  ]},
  { title: "ASSESSMENTS", links: [
    { label: "Test Builder", href: "/admin/tests", key: "tests", icon: "◫" },
    { label: "Full-Length Tests", href: "/admin/full-length", key: "full-length", icon: "▣" },
  ]},
];

export default function AdminNavigation({ onSignOut, compactMenu = false }: Props) {
  const pathname = usePathname();
  const [menuOpen,setMenuOpen]=useState(false);
  const active = pathname === "/admin" ? "overview"
    : pathname.startsWith("/admin/questions") ? "questions"
    : pathname.startsWith("/admin/full-length") ? "full-length"
    : pathname.startsWith("/admin/tests") ? "tests"
    : (pathname.startsWith("/admin/syllabus") || pathname.startsWith("/admin/exams")) ? "syllabus" : "";

  return (
    <aside className={"admin-nav"+(compactMenu?" admin-nav-compact":"")+(menuOpen?" menu-open":"")} aria-label="Admin workspace">
      <a className="admin-nav-brand" href="/admin">
        <BrandLogo tone="dark" size="nav"/><span className="admin-nav-brand-copy"><small>ADMIN STUDIO</small></span>
      </a>
      {compactMenu && <button type="button" className="admin-menu-toggle" aria-expanded={menuOpen} aria-label={menuOpen?"Close admin menu":"Open admin menu"} aria-controls="admin-compact-links" onClick={()=>setMenuOpen(v=>!v)}>{menuOpen?"×":"☰"}</button>}
      <div className="admin-nav-workspace"><span className="admin-nav-workspace-dot" /><span>Workspace</span><b>LIVE</b></div>
      <nav id={compactMenu?"admin-compact-links":undefined} aria-label="Admin navigation">
        {groups.map(group => (
          <div className="admin-nav-group" key={group.title}>
            <small className="admin-nav-group-title">{group.title}</small>
            {group.links.map(item => (
              <a key={item.key} href={item.href} onClick={()=>setMenuOpen(false)} className={active === item.key ? "active" : ""} aria-current={active === item.key ? "page" : undefined}>
                <span className="admin-nav-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span>{active === item.key && <i />}
              </a>
            ))}
          </div>
        ))}
      </nav>
      <div className="admin-nav-bottom">
        <a className="admin-nav-student" href="/dashboard"><span>↗</span> Open student site</a>
        <div className="admin-nav-profile"><span className="admin-nav-avatar">A</span><div><b>Administrator</b><small>Platform owner</small></div><button type="button" onClick={onSignOut} aria-label="Sign out" title="Sign out">↗</button></div>
      </div>
    </aside>
  );
}
