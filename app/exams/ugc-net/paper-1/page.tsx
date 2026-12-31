import Link from "next/link";
import { publicMetadata } from "../../../seo-content";
import { ugcSyllabusUrl } from "../../../ugc-net-subjects";
import s from "../../../exam-seo.module.css";

export const metadata=publicMetadata("UGC NET Paper 1 Preparation & Syllabus | Mock Buddy","Explore the ten UGC NET Paper 1 units, a practical study plan, syllabus resources, and available mock tests and previous year questions.","/exams/ugc-net/paper-1");
const units=["Teaching Aptitude","Research Aptitude","Comprehension","Communication","Mathematical Reasoning and Aptitude","Logical Reasoning","Data Interpretation","Information and Communication Technology (ICT)","People, Development and Environment","Higher Education System"];
export default function PaperOne(){return <article className={s.guide+" "+s.guideStandalone}>
 <nav className={s.crumb} aria-label="Breadcrumb"><Link href="/">Home</Link><span>/</span><Link href="/exams">Exams</Link><span>/</span><Link href="/exams/ugc-net">UGC NET</Link><span>/</span><span>Paper 1</span></nav>
 <h1>UGC NET Paper 1 preparation</h1><p>The common General Paper on Teaching and Research Aptitude tests skills relevant to teaching and research. Prepare alongside your chosen Paper 2 subject.</p>
 <section className={s.guideSection}><h2>Paper 1 syllabus: ten units</h2><ul className={s.guideList}>{units.map(unit=><li key={unit}>{unit}</li>)}</ul><p><a href={ugcSyllabusUrl}>Official UGC NET syllabus (Paper 1, code 00)</a>. Refer to the current NTA bulletin for the exam pattern and eligibility.</p></section>
 <section className={s.guideSection}><h2>How to prepare for Paper 1</h2><ol className={s.guideList}><li>Take a short diagnostic practice set and note the units that need attention.</li><li>Study teaching, research and higher education concepts, then practise examples rather than memorising definitions alone.</li><li>Practise reasoning, numerical aptitude and data interpretation under timed conditions.</li><li>Review incorrect answers and compare accuracy and time spent across units before the next test.</li></ol><p>Mock Buddy practice availability depends on published questions and tests.</p><div className={s.guideLinks}><Link href="/exams/ugc-net">Check UGC NET practice availability</Link><Link href="/exams/ugc-net/paper-2">Explore Paper 2 subjects</Link></div></section>
 </article>}
