import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import Link from "next/link";
import { ArrowLeft, Bookmark, ChartNoAxesColumnIncreasing, CheckCircle2, CircleAlert, Loader2, SlidersHorizontal, Target } from "lucide-react";
import theme from "@/app/styles/design-system.module.css";
import s from "./auth-redesign.module.css";

const inter=Inter({subsets:["latin"],display:"swap"});
type Props={ mode:"login"|"signup"|"recovery"; title:string; intro:string; children:ReactNode };

function Brand() {
  return <Link href="/" className={s.brand} aria-label="Mock Buddy home"><span className={s.mark} aria-hidden="true">M</span>Mock Buddy</Link>;
}

export function AuthShell({mode,title,intro,children}:Props) {
  return <main className={`${theme.theme} ${s.page} ${inter.className}`}>
    <div className={s.shell}>
      <aside className={s.aside}>
        <Brand/>
        <div className={s.asideCopy}>
          <span className={s.asideKicker}><Target size={17} aria-hidden="true"/> YOUR PREPARATION PARTNER</span>
          <h2 className={s.asideTitle}>Your ambition.<br/><span>Your next step.</span></h2>
          <p>Build a preparation routine around your goals, learn from your mistakes and move forward with clarity.</p>
          <div className={s.visual} aria-label="Preparation journey">
            <div className={s.visualStep}><span><SlidersHorizontal size={19} aria-hidden="true"/></span>Practise on your terms</div>
            <div className={s.visualLine} aria-hidden="true"/>
            <div className={s.visualStep}><span><ChartNoAxesColumnIncreasing size={19} aria-hidden="true"/></span>Understand your performance</div>
            <div className={s.visualLine} aria-hidden="true"/>
            <div className={s.visualStep}><span><Bookmark size={19} aria-hidden="true"/></span>Turn mistakes into revision</div>
          </div>
        </div>
        <p className={s.asideFoot}>Practice. Improve. Achieve.</p>
      </aside>
      <div className={s.formSide}>
        <div className={s.mobileBrand}><Brand/></div>
        <div className={s.formWrap}>
          <Link className={s.back} href={mode==="recovery"?"/login":"/"}><ArrowLeft size={17} aria-hidden="true"/>{mode==="recovery"?"Back to login":"Back to homepage"}</Link>
          <span className={s.kicker}>{mode==="login"?"WELCOME BACK":mode==="signup"?"START YOUR JOURNEY":"ACCOUNT SUPPORT"}</span>
          <h1 className={s.heading}>{title}</h1>
          <p className={s.intro}>{intro}</p>
          {children}
        </div>
      </div>
    </div>
  </main>;
}

export function AuthFeedback({error,notice}:{error?:string;notice?:string}) {
  return <>{error&&<div className={s.error} role="alert"><CircleAlert size={19} aria-hidden="true"/><span>{error}</span></div>}{notice&&<div className={s.notice} role="status"><CheckCircle2 size={19} aria-hidden="true"/><span>{notice}</span></div>}</>;
}

export function AuthSubmit({loading,label,loadingLabel}:{loading:boolean;label:string;loadingLabel:string}) {
  return <button className={s.submit} type="submit" disabled={loading}>{loading&&<Loader2 className={s.spinner} size={19} aria-hidden="true"/>}{loading?loadingLabel:label}</button>;
}
