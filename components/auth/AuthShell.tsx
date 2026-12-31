import BrandLogo from "@/components/brand/BrandLogo";
import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, CircleAlert, Loader2, Target, KeyRound } from "lucide-react";
import theme from "@/app/styles/design-system.module.css";
import s from "./auth-redesign.module.css";
import LoginShowcase from "./LoginShowcase";

const inter=Inter({subsets:["latin"],display:"swap"});
type Props={ mode:"login"|"signup"|"recovery"; title:string; intro:string; children:ReactNode };

function Brand({dark=false}:{dark?:boolean}) {
  return <Link href="/" className={s.brand} aria-label="Mock Buddy home"><BrandLogo tone={dark?"dark":"light"} size="wide"/></Link>;
}

export function AuthShell({mode,title,intro,children}:Props) {
  if(mode==="login") return <main className={`${theme.theme} ${s.page} ${s.loginPage} ${inter.className}`}>
    <div className={s.loginShell}>
      <aside className={s.loginShowcase} aria-label="Explore Mock Buddy">
        <div className={s.loginBrandRow}><Brand/><Link href="/" className={s.loginHome}><ArrowLeft size={16} aria-hidden="true"/> Home</Link></div>
        <div className={s.loginShowcaseBody}>
          <span className={s.loginEyebrow}>PREPARE WITH PURPOSE</span>
          <h2 className={s.loginHeadline}>Every attempt.<br/><span>Closer to success.</span></h2>
          <LoginShowcase/>
        </div>
        <p className={s.loginAsideFoot}>A Buddy for Every Attempt.</p>
      </aside>
      <div className={s.loginMobileHero}>
        <div className={s.loginBrandRow}><Link href="/" className={s.brand} aria-label="Mock Buddy home"><BrandLogo tone="white" size="wide"/></Link><Link href="/" className={s.loginHome}><ArrowLeft size={16} aria-hidden="true"/> Home</Link></div>
        <p className={s.loginMobileTag}>A Buddy for Every Attempt.</p>
        <h2>Every attempt<br/><span>takes you closer.</span></h2>
        <p>Your next step starts here.</p>
      </div>
      <div className={s.loginFormSide} data-testid="login-form-side">
        <div className={s.formWrap}>
          <h1 className={s.heading}>{title}</h1>
          <p className={s.intro}>{intro}</p>
          {children}
        </div>
      </div>
    </div>
  </main>;
  return <main className={`${theme.theme} ${s.page} ${inter.className}`}>
    <div className={`${s.shell} ${mode==="recovery"?s.recoveryShell:""}`}>
      {mode!=="recovery"&&<aside className={s.aside}>
        <Brand dark/>
        <div className={s.asideCopy}>
          <span className={s.asideKicker}><Target size={17} aria-hidden="true"/> YOUR NEXT STEP MATTERS</span>
          <h2 className={s.asideTitle}>{"Big goals begin"}<br/><span>{"with small steps."}</span></h2>
          <p>{"Your ambition deserves a plan. Build one practice session at a time."}</p>
          <div className={s.goalArt} role="img" aria-label="Illustration of a student’s journey from daily practice to their exam goal">
            <svg viewBox="0 0 340 220" focusable="false" aria-hidden="true">
              <circle cx="280" cy="43" r="42" fill="#6478ED" opacity=".15"/><circle cx="280" cy="43" r="28" fill="#6478ED" opacity=".2"/>
              <path d="M12 205H328M12 165H328M12 125H328M12 85H328" stroke="#B9C6FF" strokeDasharray="2 6" opacity=".16"/>
              <path className={s.goalTrack} d="M32 190 C60 190 65 157 98 157 S148 118 176 118 S220 74 243 74 L280 43" fill="none" stroke="#A9B8FF" strokeWidth="3" strokeLinecap="round" pathLength="1"/>
              {[{x:32,y:190},{x:98,y:157},{x:176,y:118},{x:243,y:74}].map((p,i)=><g key={i} className={s.goalPoint} style={{animationDelay:i*.25+"s"}}><circle cx={p.x} cy={p.y} r="7" fill="#17245F" stroke="#C4CDFB" strokeWidth="2"/><circle cx={p.x} cy={p.y} r="3" fill="#C4CDFB"/></g>)}
              <g className={s.goalFlag}><circle cx="280" cy="43" r="20" fill="#F0FDF4"/><path d="M273 53V32 M273 33L289 33L285 38L289 43H273" fill="none" stroke="#166534" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"/></g>
              <g fill="#EEF1FF" fontSize="11" fontWeight="500"><text x="15" y="214">Start</text><text x="79" y="143">Practise</text><text x="149" y="102">Learn</text><text x="207" y="59">Improve</text><text x="247" y="15">Your goal</text></g>
            </svg>
            <div className={s.goalTag}><Target size={17} aria-hidden="true"/><span>One purposeful session at a time.</span></div>
          </div>
          <p className={s.artNote}>Success is built in the sessions no one sees.</p>
        </div>
        <p className={s.asideFoot}>A Buddy for Every Attempt.</p>
      </aside>}
      <div className={s.formSide}>
        <div className={s.mobileBrand}><Brand/></div>
        <div className={s.formWrap}>
          <Link className={s.back} href={mode==="recovery"?"/login":"/"}><ArrowLeft size={17} aria-hidden="true"/>{mode==="recovery"?"Back to login":"Back to homepage"}</Link>
          {mode==="recovery"&&<div className={s.recoveryIcon}><KeyRound size={25} aria-hidden="true"/></div>}
          {mode!=="recovery"&&<div className={s.mobileMotivation}><Target size={17} aria-hidden="true"/><span>{"Your ambition deserves a first step."}</span></div>}
          <span className={s.kicker}>{mode==="signup"?"TAKE YOUR FIRST STEP":"ACCOUNT SUPPORT"}</span>
          <h1 className={s.heading}>{title}</h1>
          <p className={s.intro}>{intro}</p>
          {children}
          <p className="mb-auth-tagline">A Buddy for Every Attempt.</p>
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
