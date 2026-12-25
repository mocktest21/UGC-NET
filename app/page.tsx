import type { Metadata } from "next";
import Link from "next/link";
import { Inter } from "next/font/google";
import { ArrowRight, ArrowDown, BookOpen, ChartNoAxesColumnIncreasing, CheckCircle2, GraduationCap, Menu, Plus, RotateCcw, SlidersHorizontal, Target } from "lucide-react";
import theme from "./styles/design-system.module.css";
import s from "./homepage.module.css";
import { DeviceVisual, FeatureShowcase, GrowthVisual, ScrollReveal } from "./HomepageVisuals";
import PreparationJourney from "./PreparationJourney";

const inter = Inter({ subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "Mock Buddy | Personalised Competitive Exam Preparation",
  description: "Build your own practice tests, revise mistakes, track question coverage and prepare with exam-style mocks. Free access during launch, starting with UGC NET.",
};

const faqs = [
  { question: "Is Mock Buddy free?", answer: "Yes. All currently available student features are free during our launch. We may introduce paid plans in the future." },
  { question: "Which exams can I prepare for?", answer: "We are starting with UGC NET, including Paper 1 and the initial Paper 2 subjects Commerce and Management. We plan to expand to more competitive examinations over time." },
  { question: "Can I create my own practice test?", answer: "Yes. The custom test builder lets you select papers, units, question count and duration, subject to the questions available in the question bank." },
  { question: "How does Smart Quiz work?", answer: "Smart Quiz helps you revisit incorrect and bookmarked questions from your practice history. Start attempting questions and saving useful ones to build your revision material." },
  { question: "Does question coverage mean I have mastered my syllabus?", answer: "No. Coverage shows how much of our available question bank you have practised. It is not a measure of complete syllabus mastery or a guarantee of exam readiness." },
  { question: "Can I use Mock Buddy on a phone, tablet or PC?", answer: "Mock Buddy is a web platform designed for these screen sizes. Use it through your browser; no separate app download is required." },
  { question: "Are previous-year papers and live tests available?", answer: "Dedicated PYQ practice is planned. Live tests and full-length mocks depend on published schedules and available content in your practice centre." },
];

function Brand() {
  return <Link className={s.brand} href="/" aria-label="Mock Buddy home"><span className={s.mark} aria-hidden="true">M</span>Mock Buddy</Link>;
}

export default function Home() {
  return <div id="mock-buddy-home" className={`${theme.theme} ${s.home} ${inter.className}`}>
    <ScrollReveal/>
    <header className={s.header}>
      <div className={`${s.wrap} ${s.nav}`}>
        <Brand/>
        <nav className={s.navLinks} aria-label="Main navigation"><a href="#features">Features</a><a href="#how-it-works">How it works</a><a href="#exams">Exams</a><a href="#faq">FAQs</a></nav>
        <div className={s.navActions}><Link className={s.login} href="/login">Log in</Link><Link className={`${s.button} ${s.primary}`} href="/signup">Get started <ArrowRight size={16} aria-hidden="true"/></Link></div>
        <details className={s.mobile}><summary aria-label="Navigation menu"><Menu size={21} aria-hidden="true"/></summary><nav className={s.mobilePanel} aria-label="Mobile navigation"><a href="#features">Features</a><a href="#how-it-works">How it works</a><a href="#exams">Exams</a><a href="#faq">FAQs</a><Link href="/login">Log in</Link><Link className={`${s.button} ${s.primary}`} href="/signup">Get started free <ArrowRight size={16} aria-hidden="true"/></Link></nav></details>
      </div>
    </header>
    <main>
      <section className={s.hero}>
        <div className={`${s.wrap} ${s.heroGrid}`}>
          <div>
            <span className={s.eyebrow}><Target size={17} aria-hidden="true"/> YOUR PERSONALISED EXAM PREPARATION PARTNER</span>
            <h1>Don’t just take tests.<br/><span className={s.writtenText}>Learn from every one.</span></h1>
            <p className={s.lead}>Create tests around your needs, discover what holds you back and turn mistakes into focused revision. Prepare for your next exam with a clear plan, not guesswork.</p>
            <div className={s.actions}><Link className={`${s.button} ${s.primary}`} href="/signup">Start preparing for free <ArrowRight size={18} aria-hidden="true"/></Link><a className={`${s.button} ${s.secondary}`} href="#features">Try interactive demos <ArrowDown size={16} aria-hidden="true"/></a></div>
            <p className={s.note}><CheckCircle2 size={17} aria-hidden="true"/> Build confidence for exam day, one focused test at a time.</p>
            <p className={s.note} style={{marginTop:8}}>Explore the demos before you sign up.</p>
          </div>
          <GrowthVisual/>
        </div>
      </section>
      <div className={s.strip}><div className={`${s.wrap} ${s.stripGrid}`}>
        <div className={s.stripItem} data-mb-reveal><SlidersHorizontal size={25} aria-hidden="true"/><div>Practice on your terms<small>Choose your focus and pace</small></div></div>
        <div className={s.stripItem} data-mb-reveal><RotateCcw size={25} aria-hidden="true"/><div>Make mistakes useful<small>Keep your revision organised</small></div></div>
        <div className={s.stripItem} data-mb-reveal><ChartNoAxesColumnIncreasing size={25} aria-hidden="true"/><div>Know what to practise next<small>Use performance insights</small></div></div>
      </div></div>
      <section id="how-it-works" className={s.section}><div className={s.wrap}>
        <div className={s.sectionHead} data-mb-reveal><span className={s.eyebrow}>THE MOCK BUDDY APPROACH</span><h2>Practice is only the beginning.</h2><p>Every answer teaches you something. Every review gives you a clearer direction. Follow the walkthrough or explore each step yourself.</p></div>
        <PreparationJourney/>
      </div></section>
      <section id="features" className={`${s.section} ${s.soft}`}><div className={s.wrap}>
        <div className={s.sectionHead} data-mb-reveal><span className={s.eyebrow}>YOUR PREPARATION TOOLKIT</span><h2>See how Mock Buddy works.</h2><p>Try the interactive examples below and see how each tool fits into your preparation.</p></div>
        <FeatureShowcase/>
      </div></section>
      <section className={s.deviceSection} aria-labelledby="device-heading"><div className={`${s.wrap} ${s.split}`}>
        <div className={s.splitCopy} data-mb-reveal><span className={s.eyebrow}>PREPARATION WITHOUT BOUNDARIES</span><h2 id="device-heading">Make room for preparation, wherever you are.</h2><p>Fit focused practice and revision into your routine with a responsive web experience.</p></div>
        <div data-mb-reveal><DeviceVisual/></div>
      </div></section>
      <section id="exams" className={s.section}><div className={`${s.wrap} ${s.split}`}>
        <div className={s.splitCopy} data-mb-reveal><span className={s.eyebrow}>FIND YOUR EXAM</span><h2>Different exams. One smarter way to prepare.</h2><p>Mock Buddy is being built for competitive exam aspirants. We are beginning with UGC NET and plan to add more examinations as our content grows.</p><Link className={`${s.button} ${s.primary}`} href="/signup">Start UGC NET preparation <ArrowRight size={17} aria-hidden="true"/></Link></div>
        <article className={s.examCard} data-mb-reveal><div className={s.examHeader}><div className={s.featureIcon}><GraduationCap size={25} aria-hidden="true"/></div><div><h3>UGC NET</h3><p>Our initial examination offering</p></div></div><ul className={s.examList}><li><BookOpen size={18} aria-hidden="true"/> Paper 1 — General Paper</li><li><BookOpen size={18} aria-hidden="true"/> Paper 2 — Commerce</li><li><BookOpen size={18} aria-hidden="true"/> Paper 2 — Management</li></ul><p className={s.examFoot}>Practice availability depends on the published question bank and tests. More examinations and subjects are planned.</p></article>
      </div></section>
      <section id="faq" className={`${s.section} ${s.soft}`}><div className={s.wrap}>
        <div className={s.sectionHead} data-mb-reveal><span className={s.eyebrow}>FREQUENTLY ASKED QUESTIONS</span><h2>Before you get started</h2></div>
        <div className={s.faq}>{faqs.map(({question,answer},i)=><details key={question} data-mb-reveal data-mb-delay={i%3}><summary>{question}<Plus size={20} aria-hidden="true"/></summary><p>{answer}</p></details>)}</div>
      </div></section>
      <section className={s.section}><div className={s.wrap}><div className={s.launch} data-mb-reveal><div><h2>Give your ambition a plan.</h2><p>Start with one test today. Understand your performance, revisit your mistakes, and make the next session count.</p></div><Link className={`${s.button} ${s.secondary}`} href="/signup">Create your free account <ArrowRight size={17} aria-hidden="true"/></Link></div></div></section>
    </main>
    <footer className={s.footer}><div className={s.wrap}>
      <div className={s.footerGrid}><div className={s.footerIntro}><Brand/><p>Personalised competitive exam preparation. Practise with purpose, learn from mistakes and make informed decisions about what to study next.</p></div><div><h3>Explore</h3><div className={s.footerLinks}><a href="#features">Features</a><a href="#how-it-works">How it works</a><a href="#exams">Examinations</a><Link href="/about">About us</Link></div></div><div><h3>Support</h3><div className={s.footerLinks}><Link href="/contact">Contact</Link><Link href="/privacy">Privacy policy</Link><Link href="/terms">Terms and conditions</Link></div></div></div>
      <div className={s.footerBottom}><span>© {new Date().getFullYear()} Mock Buddy. All rights reserved.</span><span>Practice. Improve. Achieve.</span></div>
    </div></footer>
  </div>;
}
