import BrandLogo from "@/components/brand/BrandLogo";
import type { Metadata } from "next";
import Link from "next/link";
import { Inter } from "next/font/google";
import { ArrowRight, BarChart3, BookOpen, Bookmark, CheckCircle2, Plus, SlidersHorizontal, Target, RotateCcw, CircleX, MonitorSmartphone } from "lucide-react";
import theme from "./styles/design-system.module.css";
import s from "./landing-v2.module.css";
import { SampleQuiz, LandingMotion } from "./LandingSample";
import LandingHeader from "./LandingHeader";
import LandingHero from "./LandingHero";
import {ExamCarousel} from "./ExamDiscovery";
import hero from "./landing-hero.module.css";

const inter=Inter({subsets:["latin"],display:"swap"});
export const metadata:Metadata={
 title:"Mock Buddy — A Buddy for Every Attempt.",
 description:"Try a free sample quiz. Create personalised mock tests, understand your performance and revise your mistakes. Starting with UGC NET Paper 1, Commerce and Management.",
};
const faqs=[
 {q:"Is Mock Buddy free to use?",a:"All currently available student features are free during launch. Paid plans may be introduced in the future."},
 {q:"Which exams and subjects are available?",a:"We are beginning with UGC NET Paper 1 and Paper 2 Commerce and Management. Practice availability depends on the published question bank and tests. More examinations and subjects are planned."},
 {q:"Can I choose what to practise?",a:"Yes. Build a custom test using your choice of paper, units, question count and duration, subject to available questions. Quick practice and published full-length mocks are also available."},
 {q:"How do I revise my mistakes?",a:"Your Personal Notebook organises your previous incorrect, correct and bookmarked questions. Smart Quiz uses your practice history to help you revisit mistakes."},
 {q:"Does the homepage sample affect my results?",a:"No. The three original sample questions are an illustration of practice and feedback. Your answers and bookmarks stay in this page until you leave or reload. Actual tests and saved progress are available after signing in."},
 {q:"Can I prepare on my phone?",a:"Mock Buddy is a browser-based platform designed for phones, tablets and computers. No separate app installation is required."}
];
function Brand(){return <Link href="/" className={s.brand} aria-label="Mock Buddy home"><BrandLogo size="nav"/></Link>;}
function DeviceArt(){return <div className={s.deviceArt} data-mb-tilt aria-hidden="true"><div className={s.laptop}><div className={s.laptopScreen}><div className={s.screenNav}><BrandLogo size="mini"/></div><div className={s.screenBody}><div className={s.screenTitle}>Your preparation</div><div className={s.screenCard}><b>What will you practise today?</b>Choose a focused test.</div><div className={s.screenRows}><div className={s.screenCard}><b>Practice</b>Build a test</div><div className={s.screenCard}><b>Review</b>Your notebook</div></div><div className={s.screenButton}>Start practice</div></div></div><div className={s.laptopBase}/></div><div className={s.phone}><div className={s.screenNav}><BrandLogo size="mini"/></div><div className={s.screenBody}><div className={s.screenTitle}>Your notebook</div><div className={s.screenCard}><b>Incorrect</b>Review mistakes</div><div className={s.screenCard}><b>Saved</b>Revisit questions</div><div className={s.screenButton}>Open notebook</div></div></div></div>;}
export default function Home(){return <div id="mb-landing-v2" className={`${theme.theme} ${inter.className} ${s.home}`}>
 <LandingMotion/>
 <LandingHeader/>
 <main>
  <LandingHero/>
  <ExamCarousel/>
  <section className={hero.sampleSection} aria-label="Try Mock Buddy"><div className={s.wrap}><div className={hero.sampleLayout}><div className={hero.sampleCopy} data-reveal><span className={s.kicker}>Experience Mock Buddy</span><h2>Try your first quiz.</h2><p>Three sample questions. Instant feedback. No account needed.</p></div><div id="sample" className={hero.sampleTarget} data-reveal data-delay="1"><SampleQuiz/></div></div></div></section>
  <section className={s.section} id="features"><div className={s.wrap}><div className={s.sectionHead} data-reveal><span className={s.kicker}>From practice to progress</span><h2>One test. Three ways to get better.</h2><p>Don’t just collect scores. Use each practice session to decide what to do next.</p></div><div className={s.featureGrid}>
   <article className={s.feature} data-reveal><div className={s.featureNo}>01 / PRACTISE <SlidersHorizontal size={23}/></div><h3>Build your own test.</h3><p>Choose the paper, units, number of questions and duration. Focus on what matters today.</p><div className={s.mini} data-mb-tilt aria-hidden="true"><div className={s.miniTop}>Custom practice <small>Paper 1</small></div><div className={s.miniChips}><span>Teaching aptitude</span><span>Research aptitude</span></div><div className={s.miniRow}><span>Questions</span><b>20</b></div><div className={s.miniRow}><span>Duration</span><b>20 min</b></div><div className={s.miniButton}>Build test</div></div></article>
   <article className={s.feature} data-reveal data-delay="1"><div className={s.featureNo}>02 / UNDERSTAND <BarChart3 size={23}/></div><h3>Find your next focus.</h3><p>Compare accuracy across units and track how much of the available question bank you have attempted.</p><div className={s.mini} data-mb-tilt aria-hidden="true"><div className={s.miniTop}>Unit accuracy <small>Example</small></div><div className={s.miniRow}><span>Teaching aptitude</span><b>75%</b></div><div className={s.bar}><span style={{width:"75%"}}/></div><div className={s.miniRow}><span>Research aptitude</span><b>25%</b></div><div className={s.bar}><span style={{width:"25%"}}/></div><div className={s.miniInsight}><Target size={15}/> Revisit research aptitude</div></div></article>
   <article className={s.feature} data-reveal data-delay="2"><div className={s.featureNo}>03 / IMPROVE <RotateCcw size={23}/></div><h3>Make mistakes useful.</h3><p>Keep questions in your Personal Notebook and use Smart Quiz to revisit previous incorrect answers.</p><div className={s.mini} data-mb-tilt aria-hidden="true"><div className={s.miniTop}>Personal Notebook <small>Example</small></div><div className={s.miniNotebook}><div><CircleX size={15} color="#B91C1C"/> Incorrect <b>4</b></div><div><Bookmark size={15} color="#3046B8"/> Bookmarked <b>2</b></div><div><CheckCircle2 size={15} color="#15803D"/> Correct <b>6</b></div></div><div className={s.miniButton}>Revise with Smart Quiz</div></div></article>
  </div><p className={s.sampleCaption}>Illustrative product previews. Actual analytics reflect your own practice; question coverage is not syllabus mastery.</p></div></section>
  <section className={s.deviceSection}><div className={`${s.wrap} ${s.split}`}><div className={s.splitCopy} data-reveal><span className={s.kicker}><MonitorSmartphone size={19}/> Made for your routine</span><h2>Make room for your ambition.</h2><p>Practise between classes, revise on the go or settle in for a full-length mock. Your preparation fits into your day, wherever you study.</p><p><strong>Quick practice, custom tests and published exam-style mocks.</strong></p><Link className={s.textLink} href="/signup">Create your free account <ArrowRight size={16}/></Link></div><div data-reveal data-delay="1"><DeviceArt/></div></div></section>
  <section className={s.section} id="faq"><div className={`${s.wrap} ${s.faqLayout}`}><div className={s.sectionHead} data-reveal><span className={s.kicker}>Good to know</span><h2>Before you begin.</h2><p>Everything you need to know to start preparing with Mock Buddy.</p></div><div className={s.faqList}>{faqs.map(({q,a},i)=><details key={q} data-reveal data-delay={i%3}><summary>{q}<Plus size={20} aria-hidden="true"/></summary><p>{a}</p></details>)}</div></div></section>
  <div className={s.wrap}><section className={s.cta} data-reveal><div><h2>Make today your first step.</h2><p>One question, one insight, one better practice session at a time.</p></div><Link className={`${s.button} ${s.primary}`} href="/signup">Start preparing for free <ArrowRight size={18}/></Link></section></div>
 </main>
 <footer className={s.footer}><div className={s.wrap}><div className={s.footerTop}><div><Brand/><p>A Buddy for Every Attempt.</p></div><div><h3>Explore</h3><div className={s.footerLinks}><a href="#features">How it works</a><a href="#exams">Exams</a><Link href="/about">About us</Link></div></div><div><h3>Support</h3><div className={s.footerLinks}><Link href="/contact">Contact</Link><Link href="/privacy">Privacy policy</Link><Link href="/terms">Terms and conditions</Link></div></div></div><div className={s.footerBottom}><span>© {new Date().getFullYear()} Mock Buddy</span><span>Personalised competitive exam preparation.</span></div></div></footer>
 </div>;}
