import BrandLogo from "@/components/brand/BrandLogo";
import type { Metadata } from "next";
import Link from "next/link";
import { Inter } from "next/font/google";
import { ArrowRight } from "lucide-react";
import theme from "./styles/design-system.module.css";
import s from "./landing-v2.module.css";
import { SampleQuiz, LandingMotion } from "./LandingSample";
import LandingHeader from "./LandingHeader";
import LandingHero from "./LandingHero";
import LandingStory from "./LandingStory";
import LandingFaq from "./LandingFaq";
import {ExamCarousel} from "./ExamDiscovery";
import hero from "./landing-hero.module.css";

const inter=Inter({subsets:["latin"],display:"swap"});
export const metadata:Metadata={
 title:"Mock Buddy — A Buddy for Every Attempt.",
 description:"Try a free sample quiz. Create personalised mock tests, understand your performance and revise your mistakes. Starting with UGC NET Paper 1, Commerce and Management.",
};
function Brand(){return <Link href="/" className={s.brand} aria-label="Mock Buddy home"><BrandLogo size="nav"/></Link>;}
export default function Home(){return <div id="mb-landing-v2" className={`${theme.theme} ${inter.className} ${s.home}`}>
 <LandingMotion/>
 <LandingHeader/>
 <main>
  <LandingHero/>
  <ExamCarousel/>
  <LandingStory/>
  <section className={hero.sampleSection} aria-label="Try Mock Buddy"><div className={s.wrap}><div className={hero.sampleLayout}><div className={hero.sampleCopy} data-reveal><span className={s.kicker}>Experience Mock Buddy</span><h2>Try your first quiz.</h2><p>Three sample questions. Instant feedback. No account needed.</p></div><div id="sample" className={hero.sampleTarget} data-reveal data-delay="1"><SampleQuiz/></div></div></div></section>
  <LandingFaq/>
  <div className={s.wrap}><section className={s.cta} data-reveal><div><h2>Make today your first step.</h2><p>One question, one insight, one better practice session at a time.</p></div><Link className={`${s.button} ${s.primary}`} href="/signup">Start preparing for free <ArrowRight size={18}/></Link></section></div>
 </main>
 <footer className={s.footer}><div className={s.wrap}><div className={s.footerTop}><div><Brand/><p>A Buddy for Every Attempt.</p></div><div><h3>Explore</h3><div className={s.footerLinks}><a href="#features">How it works</a><a href="#exams">Exams</a><Link href="/about">About us</Link></div></div><div><h3>Support</h3><div className={s.footerLinks}><Link href="/contact">Contact</Link><Link href="/privacy">Privacy policy</Link><Link href="/terms">Terms and conditions</Link></div></div></div><div className={s.footerBottom}><span>© {new Date().getFullYear()} Mock Buddy</span><span>Personalised competitive exam preparation.</span></div></div></footer>
 </div>;}
