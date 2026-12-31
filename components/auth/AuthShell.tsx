import BrandLogo from "@/components/brand/BrandLogo";
import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, CircleAlert, Loader2, KeyRound, Home, Check, BookOpen, Flag } from "lucide-react";
import theme from "@/app/styles/design-system.module.css";
import s from "./auth-redesign.module.css";
import LoginShowcase from "./LoginShowcase";
import SignupJourney from "./SignupJourney";

const inter=Inter({subsets:["latin"],display:"swap"});
type Props={ mode:"login"|"signup"|"recovery"; title:string; intro:string; children:ReactNode };

function Brand({dark=false}:{dark?:boolean}) {
  return <Link href="/" className={s.brand} aria-label="Mock Buddy home"><BrandLogo tone={dark?"dark":"light"} size="wide"/></Link>;
}

function Highlight({children}:{children:ReactNode}){return <span className={s.authHighlight}>{children}<svg viewBox="0 0 170 14" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="M3 10Q75-3 167 7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" pathLength="1"/></svg><span className={s.authSparkle} aria-hidden="true">✦</span></span>;}

export function AuthShell({mode,title,intro,children}:Props) {
  if(mode==="login") return <main className={`${theme.theme} ${s.page} ${s.loginPage} ${inter.className}`}>
    <div className={s.loginShell}>
      <aside className={s.loginShowcase} aria-label="Explore Mock Buddy">
        <div className={s.loginBrandRow}><Brand/><Link href="/" className={s.loginHome}><ArrowLeft size={16} aria-hidden="true"/> Home</Link></div>
        <div className={s.loginShowcaseBody}>
          <span className={s.loginEyebrow}>PREPARE WITH PURPOSE</span>
          <h2 className={s.loginHeadline}>Every attempt.<br/><span>Closer to <Highlight>success</Highlight>.</span></h2>
          <LoginShowcase/>
        </div>
        <p className={s.loginAsideFoot}>A Buddy for Every Attempt.</p>
      </aside>
      <div className={s.loginMobileHero}>
        <div className={s.loginBrandRow}><Link href="/" className={s.brand} aria-label="Mock Buddy home"><BrandLogo tone="white" size="wide"/></Link><Link href="/" className={s.loginHome}><ArrowLeft size={16} aria-hidden="true"/> Home</Link></div>
        <p className={s.loginMobileTag}>A Buddy for Every Attempt.</p>
        <h2>Every <Highlight>attempt</Highlight><br/><span className={s.authSecondLine}>takes you closer.</span></h2>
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
  if(mode==="signup") return <main className={`${theme.theme} ${s.page} ${s.loginPage} ${s.signupPage} ${inter.className}`}>
    <div className={`${s.loginShell} ${s.signupShell}`}>
      <aside className={s.loginShowcase} aria-label="Your preparation journey">
        <div className={s.loginBrandRow}><Brand/><Link href="/" className={s.loginHome}><ArrowLeft size={16} aria-hidden="true"/> Home</Link></div>
        <div className={s.loginShowcaseBody}>
          <span className={s.loginEyebrow}>YOUR FIRST STEP TO SUCCESS</span>
          <h2 className={s.loginHeadline}>Your <Highlight>selection</Highlight><br/><span>starts here.</span></h2>
          <SignupJourney/>
        </div>
        <p className={s.loginAsideFoot}>A Buddy for Every Attempt.</p>
      </aside>
      <div className={`${s.loginMobileHero} ${s.signupHero}`}>
        <div className={s.loginBrandRow}><Link href="/" className={s.brand} aria-label="Mock Buddy home"><BrandLogo tone="white" size="wide"/></Link><Link href="/" className={s.signupHome} aria-label="Home"><Home size={19} aria-hidden="true"/></Link></div>
        <p className={s.loginMobileTag}>A Buddy for Every Attempt.</p>
        <h2>Your <Highlight>selection</Highlight><br/><span className={s.authSecondLine}>starts here.</span></h2>
        <div className={s.signupMiniJourney} aria-label="Begin, practise, achieve">{[{Icon:Check,label:"Begin"},{Icon:BookOpen,label:"Practise"},{Icon:Flag,label:"Achieve"}].map(({Icon,label})=><span key={label}><i><Icon size={14} aria-hidden="true"/></i>{label}</span>)}</div>
      </div>
      <div className={`${s.loginFormSide} ${s.signupFormSide}`} data-testid="signup-form-side">
        <div className={s.formWrap}><h1 className={s.heading}>{title}</h1><p className={s.intro}>{intro}</p>{children}</div>
      </div>
    </div>
  </main>;
  return <main className={`${theme.theme} ${s.page} ${inter.className}`}>
    <div className={`${s.shell} ${s.recoveryShell}`}>
      <div className={s.formSide}>
        <div className={s.mobileBrand}><Brand/></div>
        <div className={s.formWrap}>
          <Link className={s.back} href="/login"><ArrowLeft size={17} aria-hidden="true"/>Back to login</Link>
          <div className={s.recoveryIcon}><KeyRound size={25} aria-hidden="true"/></div>
          <span className={s.kicker}>ACCOUNT SUPPORT</span>
          <h1 className={s.heading}>{title}</h1><p className={s.intro}>{intro}</p>
          {children}<p className="mb-auth-tagline">A Buddy for Every Attempt.</p>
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
