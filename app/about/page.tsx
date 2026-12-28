"use client";
import BrandLogo from "@/components/brand/BrandLogo";

import Link from "next/link";
import {useEffect,useState} from "react";
import {ArrowRight,House,GraduationCap,Target,HeartHandshake,Telescope,ClipboardList,ChartNoAxesCombined,TrendingUp,ChevronRight,Check} from "lucide-react";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import "./about.css";

const values=[{Icon:GraduationCap,label:"Built for Aspirants"},{Icon:Target,label:"Focused on Progress"},{Icon:HeartHandshake,label:"Student First"}];
const purpose=[{Icon:Target,tag:"OUR MISSION",title:"Make preparation smarter.",detail:"Make exam preparation accessible, purposeful and personalised, helping every student understand where they stand and how to improve.",tone:"indigo"},{Icon:Telescope,tag:"OUR VISION",title:"Empower every aspirant.",detail:"Become a trusted preparation companion for competitive exam aspirants, where consistent effort leads to greater confidence.",tone:"green"}];
const journey=[{Icon:ClipboardList,title:"Practise with Purpose",detail:"Mock tests, PYQs and customised practice, wherever available.",tone:"indigo"},{Icon:ChartNoAxesCombined,title:"Understand Performance",detail:"Discover strengths, weaknesses and time-management patterns.",tone:"blue"},{Icon:TrendingUp,title:"Improve Every Day",detail:"Revise mistakes, track syllabus progress and build confidence.",tone:"green"}];

export default function AboutPage(){
 const [auth,setAuth]=useState<"loading"|"guest"|"student">("loading");
 useEffect(()=>{
  const db=createSupabaseBrowserClient();let alive=true;
  void db.auth.getUser().then(({data})=>{if(alive)setAuth(data.user?"student":"guest")}).catch(()=>{if(alive)setAuth("guest")});
  const {data:listener}=db.auth.onAuthStateChange((_event,session)=>{if(alive)setAuth(session?.user?"student":"guest")});
  return ()=>{alive=false;listener.subscription.unsubscribe()};
 },[]);
 const home=auth==="student"?"/dashboard":"/";
 return <div className="mb-about-shell">
  <header className="mb-about-header"><Link href={home} className="mb-about-brand"><BrandLogo tone="dark" size="nav"/></Link><Link href={home} className="mb-about-home" aria-label="Back to Home"><House size={17}/><span>Back to Home</span></Link></header>
  <main className="mb-about-main">
   <section className="mb-about-hero" aria-label="The Mock Buddy story">
    <div className="mb-about-hero-main">
     <div className="mb-about-copy"><span className="mb-about-kicker">THE MOCK BUDDY STORY</span><h1>Big dreams deserve smarter preparation.</h1><h2>Meet your preparation partner.</h2><p>Mock Buddy helps aspirants move beyond endless practice and turn every attempt into meaningful progress.</p><div className="mb-about-mantra">Practice <ChevronRight size={15}/> Improve <ChevronRight size={15}/> Achieve</div></div>
     <div className="mb-about-asset" aria-hidden="true"><div className="mb-about-orbit"><div className="mb-about-orbit-inner"><span>M</span></div><span className="mb-about-float mb-about-float-check"><Check size={25}/></span><span className="mb-about-float mb-about-float-chart"><ChartNoAxesCombined size={25}/></span></div></div>
    </div>
    <div className="mb-about-values">{values.map(({Icon,label})=><div key={label}><Icon size={21}/><span>{label}</span></div>)}</div>
   </section>
   <section className="mb-about-section"><h2>Why we exist</h2><div className="mb-about-purpose">{purpose.map(({Icon,tag,title,detail,tone})=><article className={"mb-about-purpose-card "+tone} key={tag}><div className="mb-about-purpose-head"><span className="mb-about-icon"><Icon size={24}/></span><div><small>{tag}</small><h3>{title}</h3></div></div><p>{detail}</p></article>)}</div></section>
   <section className="mb-about-section"><div className="mb-about-section-heading"><h2>The Mock Buddy Way</h2><p>One connected preparation journey.</p></div><ol className="mb-about-journey">{journey.map(({Icon,title,detail,tone},i)=><li className={"mb-about-step "+tone} key={title}><div className="mb-about-step-top"><span className="mb-about-icon"><Icon size={23}/></span><span className="mb-about-step-number" aria-hidden="true">0{i+1}</span></div><div className="mb-about-step-copy"><h3>{title}</h3><p>{detail}</p></div></li>)}</ol></section>
   <section className="mb-about-close"><span className="mb-about-close-icon"><HeartHandshake size={27}/></span><div className="mb-about-close-copy"><h2>Your goal. Your journey. Your Buddy.</h2><p>Take the next step towards your dreams.</p></div><div className="mb-about-actions"><Link className="mb-about-secondary" href="/contact">Contact Us</Link>{auth==="loading"?<span className="mb-about-primary" aria-disabled="true">Start Practising <ArrowRight size={16}/></span>:<Link className="mb-about-primary" href={auth==="student"?"/practice":"/signup"}>Start Practising <ArrowRight size={16}/></Link>}</div></section>
  </main>
  <footer className="mb-about-footer"><BrandLogo tone="white" size="footer"/><span>A Buddy for Every Attempt.</span></footer>
 </div>;
}
