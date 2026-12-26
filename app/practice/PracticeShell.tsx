"use client";

import Link from "next/link";
import {Inter} from "next/font/google";
import {usePathname,useRouter} from "next/navigation";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {Activity,Bell,BookOpen,ChevronDown,ExternalLink,GraduationCap,House,LifeBuoy,LogOut,NotebookPen,Radio,UserRound} from "lucide-react";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import theme from "@/app/styles/design-system.module.css";
import h from "@/app/dashboard/dashboard-home.module.css";
import s from "./practice-centre.module.css";

const inter=Inter({subsets:["latin"],display:"swap"});
const items=[{href:"/dashboard",label:"Home",Icon:House},{href:"/practice",label:"Practice",Icon:BookOpen},{href:"/analytics",label:"Analytics",Icon:Activity},{href:"/personal-notebook",label:"Notebook",Icon:NotebookPen},{href:"/live-test",label:"Live tests",Icon:Radio}];
type Notice={id:number;title:string;source_url:string};
export default function PracticeShell({children}:{children:ReactNode}){
 const pathname=usePathname(),router=useRouter();
 const [name,setName]=useState("Student"),[notices,setNotices]=useState<Notice[]|null>(null),[signing,setSigning]=useState(false),[error,setError]=useState("");
 const account=useRef<HTMLDetailsElement>(null),bell=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{let active=true;void(async()=>{const db=createSupabaseBrowserClient();const {data:{user}}=await db.auth.getUser();if(!active||!user)return;setName(String(user.user_metadata?.full_name||user.user_metadata?.name||user.email?.split("@")[0]||"Student"));const {data,error}=await db.from("nta_ugcnet_notices").select("id,title,source_url").eq("is_active",true).order("source_order",{ascending:true}).limit(6);if(active&&!error)setNotices((data||[]).filter(n=>/^https?:\/\//i.test(n.source_url)));})().catch(()=>{});return()=>{active=false};},[]);
 useEffect(()=>{function outside(e:PointerEvent){if(e.target instanceof Node)for(const d of [account.current,bell.current])if(d&&!d.contains(e.target))d.open=false}function escape(e:KeyboardEvent){if(e.key==="Escape")for(const d of [account.current,bell.current])if(d?.open){d.open=false;d.querySelector("summary")?.focus()}}document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape)}},[]);
 async function signOut(){if(signing)return;setSigning(true);setError("");try{const {error}=await createSupabaseBrowserClient().auth.signOut();if(error)throw error;router.replace("/login");}catch{setError("Could not log out. Try again.");setSigning(false);}}
 const first=name.trim().split(/\s+/)[0]||"Student",initials=name.trim().split(/\s+/).slice(0,2).map(v=>v[0]).join("").toUpperCase()||"S";
 return <div className={`${theme.theme} ${inter.className} ${h.page} ${s.shell}`}>
  <header className={h.header}><div className={h.headerInner}>
   <Link href="/dashboard" className={h.brand}><span className={h.mark} aria-hidden="true">M</span>Mock Buddy</Link>
   <nav className={h.nav} aria-label="Student navigation">{items.map(({href,label,Icon})=><Link key={href} href={href} aria-current={pathname===href||pathname.startsWith(href+"/")?"page":undefined}><Icon size={19} aria-hidden="true"/><span>{label}</span></Link>)}</nav>
   <div className={h.headerActions}><details ref={bell} className={h.noticeMenu}><summary aria-label="Official updates"><Bell size={22} aria-hidden="true"/>{Boolean(notices?.length)&&<span className={h.noticeDot} aria-hidden="true"/>}</summary><div className={h.noticePopover}><h2>Official updates</h2>{notices?.length?notices.map(n=><a key={n.id} href={n.source_url} target="_blank" rel="noopener noreferrer">{n.title}<ExternalLink size={15}/></a>):<p className={h.note}>{notices===null?"Notices unavailable.":"No active notices."}</p>}<a href="https://ugcnet.nta.nic.in/" target="_blank" rel="noopener noreferrer">Official NTA website <ExternalLink size={15}/></a></div></details>
   <details className={h.account} ref={account}><summary aria-label="Account menu"><span className={h.avatar}>{initials}</span><span className={h.accountName}>{first}</span><ChevronDown size={16}/></summary><div className={h.menu}><Link href="/profile"><UserRound size={18}/>My profile</Link><Link href="/mentorship"><GraduationCap size={18}/>Mentorship</Link><Link href="/contact"><LifeBuoy size={18}/>Help &amp; support</Link><button type="button" disabled={signing} onClick={()=>void signOut()}><LogOut size={18}/>{signing?"Logging out…":"Log out"}</button>{error&&<p role="alert">{error}</p>}</div></details></div>
  </div></header>
  {children}
 </div>;
}
