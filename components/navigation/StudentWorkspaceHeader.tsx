"use client";
import BrandLogo from "@/components/brand/BrandLogo";
import {NotificationBell} from "@/components/notifications/NotificationProvider";

import Link from "next/link";
import {usePathname,useRouter} from "next/navigation";
import {createContext,useContext,useEffect,useRef,useState,type ReactNode,type Dispatch,type SetStateAction} from "react";
export type MobileHeaderInfo={path:string;name?:string;proPreview:boolean};
export const MobileHeaderContext=createContext<Dispatch<SetStateAction<MobileHeaderInfo|null>>|null>(null);
import {BookOpen,NotebookPen,House,Info,Radio,Activity,GraduationCap,UserRound,LogOut,ChevronDown,Mail} from "lucide-react";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import {verifiedStudentForRead,invalidateStudentNavigation} from "@/lib/student/navigation-cache";
const items=[{href:"/dashboard",label:"Home",Icon:House},{href:"/analytics",label:"Analytics",Icon:Activity},{href:"/practice",label:"Practice",Icon:BookOpen},{href:"/live-test",label:"Live Test",Icon:Radio},{href:"/personal-notebook",label:"Notebook",Icon:NotebookPen},{href:"/mentorship",label:"Mentorship",Icon:GraduationCap}];
export default function StudentWorkspaceHeader({name,rightSlot,leftSlot,mobileMenuExtra,showNav=true,proPreview=false,persistent=false}:{name?:string;rightSlot?:ReactNode;leftSlot?:ReactNode;mobileMenuExtra?:ReactNode;showNav?:boolean;proPreview?:boolean;persistent?:boolean}){
 const pathname=usePathname(),router=useRouter();
 const publish=useContext(MobileHeaderContext);
 useEffect(()=>{if(publish&&!persistent)publish({path:pathname,name:name&&name!=="Student"?name:undefined,proPreview});},[publish,persistent,pathname,name,proPreview]);
 const [resolvedName,setResolvedName]=useState(name||"Student"),[signingOut,setSigningOut]=useState(false),[error,setError]=useState("");
 const profile=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{if(name){setResolvedName(name);return;}let active=true;void verifiedStudentForRead(createSupabaseBrowserClient()).then(({data})=>{if(active&&data.user)setResolvedName(String(data.user.user_metadata?.full_name||data.user.user_metadata?.name||data.user.email?.split("@")[0]||"Student"))}).catch(()=>{});return()=>{active=false}},[name]);
 useEffect(()=>{if(profile.current)profile.current.open=false},[pathname]);
 useEffect(()=>{const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&profile.current&&!profile.current.contains(e.target))profile.current.open=false};const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"&&profile.current?.open){profile.current.open=false;profile.current.querySelector("summary")?.focus()}};document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape)}},[]);
 async function signOut(){if(signingOut)return;setSigningOut(true);setError("");try{const db=createSupabaseBrowserClient();invalidateStudentNavigation(db);const {error}=await db.auth.signOut();if(error)throw error;router.replace("/login")}catch{setError("Could not log out. Try again.");setSigningOut(false)}}
 const initials=resolvedName.trim().split(/\s+/).slice(0,2).map(v=>v[0]).join("").toUpperCase()||"S";
 return <header className="mm-workspace-header mm-shared-student-header mb-signature-header">
 <div className="mm-header-leading">{leftSlot}<Link className="mm-brand" href="/dashboard"><BrandLogo tone="dark" size="nav"/>{persistent&&<span className="mb-mobile-brand-tagline">A Buddy for Every Attempt.</span>}</Link></div>
 {showNav&&<nav className="mm-workspace-nav" aria-label="Student navigation">{items.map(({href,label,Icon})=>{const active=pathname===href||pathname.startsWith(href+"/");return <Link key={href} href={href} prefetch={true} className={active?"active":""} aria-current={active?"page":undefined}><Icon size={15} aria-hidden="true"/><span>{label}</span></Link>})}</nav>}
 <div className="mm-header-account">{rightSlot}<NotificationBell/><details ref={profile} className="mb-signature-account"><summary aria-label="Account menu"><span className="mb-signature-avatar" style={proPreview?{boxShadow:"0 0 0 2px #ffd36b"}:undefined}>{initials}</span>{proPreview&&<span title="PRO design preview" aria-label="PRO design preview" style={{background:"#ffd36b",color:"#211b50",fontSize:9,fontWeight:750,borderRadius:4,padding:"2px 4px"}}>PRO</span>}{persistent?<span className="mb-mobile-profile-copy"><span className="mb-signature-account-name">{resolvedName.trim().split(/\s+/)[0]||"Student"}</span><span className="mb-mobile-profile-label">My profile</span></span>:<span className="mb-signature-account-name">{resolvedName.trim().split(/\s+/)[0]||"Student"}</span>}<ChevronDown size={14} aria-hidden="true"/></summary><div className="mb-signature-profile-menu"><small>Student account</small><strong>{resolvedName}</strong><Link href="/profile"><UserRound size={16}/>My profile</Link><Link href="/profile?exam=1"><GraduationCap size={16}/>Switch / manage exams</Link><Link href="/mentorship"><GraduationCap size={16}/>Mentorship</Link><Link href="/about"><Info size={16}/>About Us</Link><Link href="/contact"><Mail size={16}/>Contact Us</Link>{mobileMenuExtra&&<div>{mobileMenuExtra}</div>}<button type="button" disabled={signingOut} onClick={()=>void signOut()}><LogOut size={16}/>{signingOut?"Logging out…":"Log out"}</button>{error&&<small role="alert">{error}</small>}</div></details></div>
 </header>;
}
