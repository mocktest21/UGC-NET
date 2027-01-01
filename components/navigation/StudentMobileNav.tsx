"use client";

import Link from "next/link";
import {House,Activity,BookOpen,Radio,NotebookPen,GraduationCap} from "lucide-react";
import {usePathname} from "next/navigation";
import {useEffect,useLayoutEffect,useRef,useState} from "react";

const items = [
  { label: "Home", href: "/dashboard", Icon: House },
  { label: "Analytics", href: "/analytics", Icon: Activity },
  { label: "Practice", href: "/practice", Icon: BookOpen },
  { label: "Live Test", href: "/live-test", Icon: Radio },
  { label: "Notebook", href: "/personal-notebook", Icon: NotebookPen },
  { label: "Mentorship", href: "/mentorship", Icon: GraduationCap },
];

export default function StudentMobileNav() {
  const pathname = usePathname();
  const [pending,setPending]=useState<string|null>(null);
  const navRef=useRef<HTMLElement>(null),indicatorRef=useRef<HTMLSpanElement>(null);
  const activeHref=items.find(item=>pathname===item.href||pathname.startsWith(item.href+"/"))?.href;
  const visualHref=pending||activeHref;
  useEffect(()=>{setPending(null)},[pathname]);
  useEffect(()=>{if(!pending)return;const timer=window.setTimeout(()=>setPending(null),5000);return()=>window.clearTimeout(timer)},[pending]);
  const hiddenRoutes = ["/login", "/signup", "/onboarding", "/forgot-password", "/reset-password", "/about", "/contact", "/terms", "/privacy"];
  const isPublicOrAdmin = pathname === "/" || pathname === "/exams" || pathname.startsWith("/exams/") || pathname.startsWith("/admin") || pathname.startsWith("/auth") || hiddenRoutes.some(path => pathname === path || pathname.startsWith(path + "/"));
  const isTestWindow = pathname.startsWith("/practice/session") || pathname.startsWith("/test/");
  const hidden=isPublicOrAdmin||isTestWindow;
  useLayoutEffect(()=>{
   const nav=navRef.current,indicator=indicatorRef.current;if(!nav||!indicator)return;
   const measure=()=>{
    const icon=nav.querySelector<HTMLElement>('[data-nav-visual="true"] .mb-bottom-icon');
    if(!icon||!nav.clientWidth){indicator.style.opacity="0";return}
    const a=nav.getBoundingClientRect(),b=icon.getBoundingClientRect();
    indicator.style.width=b.width+"px";indicator.style.height=b.height+"px";
    indicator.style.transform="translate3d("+(b.left-a.left-nav.clientLeft)+"px,"+(b.top-a.top-nav.clientTop)+"px,0)";
    indicator.style.opacity="1";
   };
   measure();const observer=typeof ResizeObserver!=="undefined"?new ResizeObserver(measure):null;
   observer?.observe(nav);window.addEventListener("resize",measure);
   return()=>{observer?.disconnect();window.removeEventListener("resize",measure)};
  },[visualHref,hidden]);
  if (hidden) return null;

  return (
    <nav ref={navRef} className="mm-bottom-nav mb-signature-bottom mb-n1-nav" aria-label="Student quick navigation"><span ref={indicatorRef} className="mb-n1-indicator" aria-hidden="true"/>
      {items.map(item => {
        const Icon = item.Icon;
        const active = item.href === "/dashboard" ? pathname === "/dashboard" : pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link key={item.href} className={active ? "mm-bottom-link mm-bottom-active" : "mm-bottom-link"} href={item.href} prefetch={true} aria-current={active?"page":undefined} data-nav-visual={visualHref===item.href} onClick={event=>{if(event.defaultPrevented||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button!==0)return;setPending(active?null:item.href)}}>
            <span className="mb-bottom-icon" aria-hidden="true"><Icon size={20} strokeWidth={1.8}/></span>
            <small>{item.label}</small>
          </Link>
        );
      })}
    </nav>
  );
}
