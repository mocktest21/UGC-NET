import type { Metadata } from "next";
import Link from "next/link";
import { Inter } from "next/font/google";
import { ArrowRight, ArrowDown, BookOpen, Bookmark, ChartNoAxesColumnIncreasing, Check, CheckCircle2, CircleX, ClipboardList, Clock3, GraduationCap, Layers, Menu, Plus, RotateCcw, SlidersHorizontal, Target, Zap } from "lucide-react";
import theme from "./styles/design-system.module.css";
import s from "./homepage.module.css";

const inter = Inter({ subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "Mock Buddy | Personalised Competitive Exam Preparation",
  description: "Build your own practice tests, revise mistakes, track question coverage and prepare with exam-style mocks. Free access during launch, starting with UGC NET.",
};

const steps = [
  { icon: SlidersHorizontal, title: "Practise your way", description: "Choose what to study and how much time to spend." },
  { icon: ChartNoAxesColumnIncreasing, title: "Understand your results", description: "See performance across units and topics after practice." },
  { icon: Bookmark, title: "Learn from mistakes", description: "Revisit incorrect answers and questions you saved." },
  { icon: RotateCcw, title: "Practise with purpose", description: "Use focused revision to work on areas that need attention." },
];

const features = [
  { icon: SlidersHorizontal, title: "Build Your Own Test", description: "Choose papers, units, question count and duration. Make practice fit your preparation, not the other way around.", preview: ["Select units", "Set question count", "Choose duration"] },
  { icon: Zap, title: "Smart Quiz", description: "Return to incorrect answers and weaker units instead of starting every practice session from scratch.", preview: ["Revisit incorrect answers", "Focus on weaker units"] },
  { icon: Bookmark, title: "Personal Notebook", description: "Keep track of attempted questions, saved questions and past mistakes in one organised revision space.", preview: ["Incorrect questions", "Bookmarked questions", "Attempt history"] },
  { icon: ChartNoAxesColumnIncreasing, title: "Performance Analytics", description: "Explore your accuracy and performance across papers, units and topics to decide what needs more practice.", preview: ["Paper-wise insights", "Unit-wise analysis", "Topic-wise performance"] },
  { icon: Layers, title: "Question Coverage Tracker", description: "See which parts of the available question bank you have practised and discover areas you have not covered yet.", preview: ["Practised questions", "Unseen questions", "Unit coverage"] },
  { icon: ClipboardList, title: "Exam-style Practice", description: "Choose quick practice or attempt full-length mock tests and scheduled live tests when published.", preview: ["Quick practice", "Full-length mocks", "Live tests"] },
];

const faqs = [
  { question: "Is Mock Buddy free?", answer: "Yes. All currently available student features are free during our launch. We may introduce paid plans in the future." },
  { question: "Which exams can I prepare for?", answer: "We are starting with UGC NET, including Paper 1 and the initial Paper 2 subjects Commerce and Management. We plan to expand to more competitive examinations over time." },
  { question: "Can I create my own practice test?", answer: "Yes. The custom test builder lets you select papers, units, question count and duration, subject to the questions available in the question bank." },
  { question: "How does Smart Quiz work?", answer: "Smart Quiz uses your previous practice to help you revisit incorrect answers and weaker units. Start attempting questions to build your personal revision history." },
  { question: "Does question coverage mean I have mastered my syllabus?", answer: "No. Coverage shows how much of our available question bank you have practised. It is not a measure of complete syllabus mastery or a guarantee of exam readiness." },
  { question: "Are previous-year papers and live tests available?", answer: "Dedicated PYQ practice is planned. Live tests and full-length mocks depend on published schedules and available content in your practice centre." },
];

function Brand() {
  return <Link className={s.brand} href="/" aria-label="Mock Buddy home"><span className={s.mark} aria-hidden="true">M</span>Mock Buddy</Link>;
}

function ProductPreview() {
  return <div className={s.demo} aria-label="Illustrative preparation workflow, not live student data">
    <div className={s.demoTop}><strong><Target size={18} aria-hidden="true"/> Your preparation workspace</strong><span className={s.demoLabel}>Product preview</span></div>
    <div className={s.demoBody}>
      <div className={s.demoPanel}>
        <h3><SlidersHorizontal size={17} aria-hidden="true"/> Build a practice test</h3>
        <div className={s.demoChips}><span className={s.demoChip}>Choose paper</span><span className={s.demoChip}>Select units</span><span className={s.demoChip}><Clock3 size={13} aria-hidden="true"/> Set duration</span></div>
      </div>
      <div className={s.demoPanel}>
        <h3><Bookmark size={17} aria-hidden="true"/> Your revision notebook</h3>
        <div className={s.demoRows}>
          <div className={s.demoRow}><CircleX className={s.statusError} size={18} aria-hidden="true"/><strong>Incorrect answers</strong><small>Revisit</small></div>
          <div className={s.demoRow}><Bookmark className={s.statusReview} size={18} aria-hidden="true"/><strong>Saved questions</strong><small>Review</small></div>
        </div>
      </div>
      <div className={s.demoBottom}><Zap size={22} aria-hidden="true"/><div><strong>Ready for focused revision?</strong><span>Practise mistakes and weaker units with Smart Quiz.</span></div></div>
    </div>
    <p className={s.demoCaption}>Illustration of the preparation workflow, not live student data.</p>
  </div>;
}

export default function Home() {
  return <div className={`${theme.theme} ${s.home} ${inter.className}`}>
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
            <h1>Don’t just take tests.<br/><span>Learn from every one.</span></h1>
            <p className={s.lead}>Create your own practice tests, discover your weak areas and turn mistakes into focused revision. Everything you need to make practice more purposeful, in one workspace.</p>
            <div className={s.actions}><Link className={`${s.button} ${s.primary}`} href="/signup">Start preparing for free <ArrowRight size={18} aria-hidden="true"/></Link><a className={`${s.button} ${s.secondary}`} href="#features">Explore features <ArrowDown size={16} aria-hidden="true"/></a></div>
            <p className={s.note}><CheckCircle2 size={17} aria-hidden="true"/> All available features free during launch.</p>
            <p className={s.note} style={{marginTop:8}}>Starting with <a href="#exams">UGC NET</a> · More exams planned.</p>
          </div>
          <ProductPreview/>
        </div>
      </section>
      <div className={s.strip}><div className={`${s.wrap} ${s.stripGrid}`}>
        <div className={s.stripItem}><SlidersHorizontal size={25} aria-hidden="true"/><div>Practice on your terms<small>Choose your focus and pace</small></div></div>
        <div className={s.stripItem}><RotateCcw size={25} aria-hidden="true"/><div>Make mistakes useful<small>Keep your revision organised</small></div></div>
        <div className={s.stripItem}><ChartNoAxesColumnIncreasing size={25} aria-hidden="true"/><div>Know what to practise next<small>Use performance insights</small></div></div>
      </div></div>
      <section id="how-it-works" className={s.section}><div className={s.wrap}>
        <div className={s.sectionHead}><span className={s.eyebrow}>THE MOCK BUDDY APPROACH</span><h2>Practice is only the beginning.</h2><p>Build a preparation routine where every attempt helps inform your next one.</p></div>
        <div className={s.steps}>{steps.map(({icon:Icon,title,description},i)=><article className={s.step} key={title}><div className={s.stepTop}><Icon size={26} aria-hidden="true"/><span>STEP 0{i+1}</span></div><h3>{title}</h3><p>{description}</p></article>)}</div>
      </div></section>
      <section id="features" className={`${s.section} ${s.soft}`}><div className={s.wrap}>
        <div className={s.sectionHead}><span className={s.eyebrow}>YOUR PREPARATION TOOLKIT</span><h2>One workspace. More ways to improve.</h2><p>From your first practice session to focused revision, each tool has a purpose.</p></div>
        <div className={s.featureGrid}>{features.map(({icon:Icon,title,description,preview})=><article className={s.feature} key={title}><div className={s.featureIcon}><Icon size={23} aria-hidden="true"/></div><h3>{title}</h3><p>{description}</p><div className={s.featureVisual}>{preview.map(item=><div className={s.visualLine} key={item}><Check size={15} aria-hidden="true"/><span>{item}</span></div>)}</div></article>)}</div>
      </div></section>
      <section id="exams" className={s.section}><div className={`${s.wrap} ${s.split}`}>
        <div className={s.splitCopy}><span className={s.eyebrow}>FIND YOUR EXAM</span><h2>Different exams. One smarter way to prepare.</h2><p>Mock Buddy is being built for competitive exam aspirants. We are beginning with UGC NET and plan to add more examinations as our content grows.</p><Link className={`${s.button} ${s.primary}`} href="/signup">Start UGC NET preparation <ArrowRight size={17} aria-hidden="true"/></Link></div>
        <article className={s.examCard}><div className={s.examHeader}><div className={s.featureIcon}><GraduationCap size={25} aria-hidden="true"/></div><div><h3>UGC NET</h3><p>Our initial examination offering</p></div></div><ul className={s.examList}><li><BookOpen size={18} aria-hidden="true"/> Paper 1 — General Paper</li><li><BookOpen size={18} aria-hidden="true"/> Paper 2 — Commerce</li><li><BookOpen size={18} aria-hidden="true"/> Paper 2 — Management</li></ul><p className={s.examFoot}>Practice availability depends on the published question bank and tests. More examinations and subjects are planned.</p></article>
      </div></section>
      <section id="faq" className={`${s.section} ${s.soft}`}><div className={s.wrap}>
        <div className={s.sectionHead}><span className={s.eyebrow}>FREQUENTLY ASKED QUESTIONS</span><h2>Before you get started</h2></div>
        <div className={s.faq}>{faqs.map(({question,answer})=><details key={question}><summary>{question}<Plus size={20} aria-hidden="true"/></summary><p>{answer}</p></details>)}</div>
      </div></section>
      <section className={s.section}><div className={s.wrap}><div className={s.launch}><div><h2>Make your next practice session count.</h2><p>Explore all currently available preparation tools for free during launch. Start with your exam and build your own routine.</p></div><Link className={`${s.button} ${s.secondary}`} href="/signup">Create your free account <ArrowRight size={17} aria-hidden="true"/></Link></div></div></section>
    </main>
    <footer className={s.footer}><div className={s.wrap}>
      <div className={s.footerGrid}><div className={s.footerIntro}><Brand/><p>Personalised competitive exam preparation. Practise with purpose, learn from mistakes and make informed decisions about what to study next.</p></div><div><h3>Explore</h3><div className={s.footerLinks}><a href="#features">Features</a><a href="#how-it-works">How it works</a><a href="#exams">Examinations</a><Link href="/about">About us</Link></div></div><div><h3>Support</h3><div className={s.footerLinks}><Link href="/contact">Contact</Link><Link href="/privacy">Privacy policy</Link><Link href="/terms">Terms and conditions</Link></div></div></div>
      <div className={s.footerBottom}><span>© {new Date().getFullYear()} Mock Buddy. All rights reserved.</span><span>Practice. Improve. Achieve.</span></div>
    </div></footer>
  </div>;
}
