import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, CircleAlert, Loader2, Target, KeyRound } from "lucide-react";
import theme from "@/app/styles/design-system.module.css";
import s from "./auth-redesign.module.css";

const inter=Inter({subsets:["latin"],display:"swap"});
type Props={ mode:"login"|"signup"|"recovery"; title:string; intro:string; children:ReactNode };

function Brand() {
  return <Link href="/" className={s.brand} aria-label="Mock Buddy home"><span className={s.mark} aria-hidden="true">M</span>Mock Buddy</Link>;
}

export function AuthShell({mode,title,intro,children}:Props) {
  return <main className={`${theme.theme} ${s.page} ${inter.className}`}>
    <div className={`${s.shell} ${mode==="recovery"?s.recoveryShell:""}`}>
      {mode!=="recovery"&&<aside className={s.aside}>
        <Brand/>
        <div className={s.asideCopy}>
          <span className={s.asideKicker}><Target size={17} aria-hidden="true"/> YOUR NEXT STEP MATTERS</span>
          <h2 className={s.asideTitle}>{mode==="signup"?"Big goals begin":"Keep moving"}<br/><span>{mode==="signup"?"with small steps.":"towards your goal."}</span></h2>
          <p>{mode==="signup"?"Your ambition deserves a plan. Build one practice session at a time.":"Every focused session is an opportunity to learn, improve and prepare with greater confidence."}</p>
          <div className={s.progressArt} role="img" aria-label="Symbolic preparation milestones, not predicted results">
            <svg viewBox="0 0 320 150" aria-hidden="true" focusable="false">
              <g className={s.artGrid}><path d="M8 35H312 M8 75H312 M8 115H312 M8 145H312"/></g>
              <g className={s.artBars}>{[28,53,80,115].map((h,i)=><rect key={i} x={22+i*76} y={145-h} width="44" height={h} rx="6" style={{animationDelay:i*120+"ms",opacity:.22+i*.17}}/>)}</g>
              <path className={s.artLine} pathLength="1" d="M44 107 Q81 99 120 81 T196 54 T272 15 L297 7"/>
              <g className={s.artFinish}><path d="M283 6L297 7L292 20" fill="none" stroke="#C4CDFB" strokeWidth="3" strokeLinecap="round"/><circle cx="293" cy="43" r="12" fill="#F0FDF4"/><path d="M287 43l4 4 7-8" fill="none" stroke="#166534" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></g>
            </svg>
            <div className={s.artLabels}><span>Practise</span><span>Analyse</span><span>Revise</span><span>Refine</span></div>
          </div>
          <p className={s.artNote}>Progress begins with showing up.</p>
        </div>
        <p className={s.asideFoot}>Practice. Improve. Achieve.</p>
      </aside>}
      <div className={s.formSide}>
        <div className={s.mobileBrand}><Brand/></div>
        <div className={s.formWrap}>
          <Link className={s.back} href={mode==="recovery"?"/login":"/"}><ArrowLeft size={17} aria-hidden="true"/>{mode==="recovery"?"Back to login":"Back to homepage"}</Link>
          {mode==="recovery"&&<div className={s.recoveryIcon}><KeyRound size={25} aria-hidden="true"/></div>}
          <span className={s.kicker}>{mode==="login"?"CONTINUE YOUR JOURNEY":mode==="signup"?"TAKE YOUR FIRST STEP":"ACCOUNT SUPPORT"}</span>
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
