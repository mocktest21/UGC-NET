"use client";
import BrandLogo from "@/components/brand/BrandLogo";


import { usePathname } from "next/navigation";
import "./admin-navigation.css";

type Props = { onSignOut?: () => void };

const groups = [
  { title: "WORKSPACE", links: [
    { label: "Overview", href: "/admin", key: "overview", icon: "⌂" },
  ]},
  { title: "CONTENT", links: [
    { label: "Question Bank", href: "/admin/questions", key: "questions", icon: "▤" },
    { label: "Syllabus", href: "/admin/syllabus", key: "syllabus", icon: "▦" },
  ]},
  { title: "ASSESSMENTS", links: [
    { label: "Test Builder", href: "/admin/tests", key: "tests", icon: "◫" },
    { label: "Full-Length Tests", href: "/admin/full-length", key: "full-length", icon: "▣" },
  ]},
];

export default function AdminNavigation({ onSignOut }: Props) {
  const pathname = usePathname();
  const active = pathname === "/admin" ? "overview"
    : pathname.startsWith("/admin/questions") ? "questions"
    : pathname.startsWith("/admin/full-length") ? "full-length"
    : pathname.startsWith("/admin/tests") ? "tests"
    : pathname.startsWith("/admin/syllabus") ? "syllabus" : "";

  return (
    <aside className="admin-nav" aria-label="Admin workspace">
      <a className="admin-nav-brand" href="/admin">
        <BrandLogo tone="dark" size="nav"/><span className="admin-nav-brand-copy"><small>ADMIN STUDIO</small></span>
      </a>
      <div className="admin-nav-workspace"><span className="admin-nav-workspace-dot" /><span>Workspace</span><b>LIVE</b></div>
      <nav aria-label="Admin navigation">
        {groups.map(group => (
          <div className="admin-nav-group" key={group.title}>
            <small className="admin-nav-group-title">{group.title}</small>
            {group.links.map(item => (
              <a key={item.key} href={item.href} className={active === item.key ? "active" : ""} aria-current={active === item.key ? "page" : undefined}>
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
