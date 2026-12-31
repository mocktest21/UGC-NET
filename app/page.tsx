import BrandLogo from "@/components/brand/BrandLogo";
import { publicMetadata, siteUrl } from "./seo-content";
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
export const metadata=publicMetadata("Mock Buddy | Mock Tests, PYQs & Competitive Exam Preparation","Explore competitive exam preparation for UGC NET, SSC, Banking, JEE Main, NEET UG and CSIR NET. Practise available mock tests and previous year questions with performance insights.","/");
const brandSchema={"@context":"https://schema.org","@graph":[{"@type":"Organization","@id":siteUrl+"/#organization",name:"Mock Buddy",url:siteUrl+"/",logo:siteUrl+"/brand/logo-horizontal-light.svg"},{"@type":"WebSite","@id":siteUrl+"/#website",name:"Mock Buddy",url:siteUrl+"/",publisher:{"@id":siteUrl+"/#organization"}}]};
function Brand(){return <Link href="/" className={s.brand} aria-label="Mock Buddy home"><BrandLogo size="footer"/></Link>;}
export default function Home(){return <div id="mb-landing-v2" className={`${theme.theme} ${inter.className} ${s.home}`}>
 <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(brandSchema).replace(/</g,"\\u003c")}}/>
 <LandingMotion/>
 <LandingHeader/>
 <main>
  <LandingHero/>
  <ExamCarousel/>
  <LandingStory/>
  <section className={hero.sampleSection} aria-label="Try Mock Buddy"><div className={s.wrap}><div className={hero.sampleLayout}><div className={hero.sampleCopy} data-reveal><span className={s.kicker}>Experience Mock Buddy</span><h2>Try your first quiz.</h2><p>Three sample questions. Instant feedback. No account needed.</p></div><div id="sample" className={hero.sampleTarget} data-reveal data-delay="1"><SampleQuiz/></div></div></div></section>
  <LandingFaq/>
  <div className={s.wrap}>
   <section className={s.finalCta} aria-labelledby="mb-final-cta" data-reveal>
    <div className={s.finalCtaCopy}><span className={s.finalCtaKicker}>Your next step starts here</span><h2 id="mb-final-cta">Your goal. Your journey.<em>We're with you.</em></h2><p>Practise mock tests and PYQs. Learn from every attempt.</p></div>
    <Link className={s.finalCtaLink} href="/signup">Start preparing for free <ArrowRight aria-hidden="true"/></Link>
   </section>
  </div>
 </main>
 <footer className={s.finalFooter}>
  <div className={s.wrap}>
   <div className={s.finalFooterGrid}>
    <div className={s.finalFooterBrand}><Brand/><p className={s.footerTagline}>A Buddy for Every Attempt.</p><p>Mock tests, previous year questions and personalised practice for competitive exam preparation.</p></div>
    <nav className={s.finalFooterNav} aria-label="Exam preparation"><h3>Explore exams</h3><Link href="/exams">All exams</Link><Link href="/exams/ugc-net">UGC NET preparation</Link><Link href="/exams/ugc-net/paper-1">UGC NET Paper 1</Link><Link href="/exams/ugc-net/paper-2">UGC NET Paper 2 subjects</Link><Link href="/about">About Mock Buddy</Link></nav>
    <nav className={s.finalFooterNav} aria-label="Preparation resources"><h3>Preparation</h3><a href="#features">How it works</a><a href="#sample">Free sample quiz</a><a href="#faq">FAQs</a></nav>
    <nav className={s.finalFooterNav} aria-label="Support and policies"><h3>Support</h3><Link href="/contact">Contact us</Link><Link href="/privacy">Privacy policy</Link><Link href="/terms">Terms &amp; conditions</Link></nav>
   </div>
   <div className={s.finalFooterBottom}><span>© {new Date().getFullYear()} Mock Buddy.</span><span>Independent exam preparation platform. No affiliation with examination authorities.</span></div>
  </div>
 </footer>
 </div>;}
