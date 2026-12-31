import Link from "next/link";
import { publicMetadata } from "../../../seo-content";
import { ugcSubjects, ugcSyllabusUrl } from "../../../ugc-net-subjects";
import s from "../../../exam-seo.module.css";

export const metadata=publicMetadata("UGC NET Paper 2 Subjects & Syllabus Directory | Mock Buddy","Find UGC NET Paper 2 subject codes across all subjects in the UGC syllabus directory, official syllabus resources and preparation guidance.","/exams/ugc-net/paper-2");
export default function PaperTwo(){return <article className={s.guide+" "+s.guideStandalone}>
 <nav className={s.crumb} aria-label="Breadcrumb"><Link href="/">Home</Link><span>/</span><Link href="/exams">Exams</Link><span>/</span><Link href="/exams/ugc-net">UGC NET</Link><span>/</span><span>Paper 2</span></nav>
 <h1>UGC NET Paper 2 subjects and syllabus</h1><p>Find your subject using the UGC NET Bureau syllabus directory below. Paper 2 is subject-specific; prepare it alongside the common Paper 1.</p><p>This is a syllabus reference, not a list of live Mock Buddy tests. Subject eligibility and availability can vary by examination cycle. Check the current NTA bulletin before applying.</p>
 <section className={s.guideSection}><h2>Paper 2 subject codes</h2><p>Browse {ugcSubjects.length} entries in the official syllabus directory, including recently added subjects. Names are shortened for readability.</p><div className={s.guideLinks}><a href={ugcSyllabusUrl}>Open official subject syllabi</a><a href="https://ugcnet.nta.ac.in/">Current NTA notifications</a></div><ul className={s.subjectGrid}>{ugcSubjects.map(subject=><li key={subject.code} id={"subject-"+subject.code}><span>{subject.code}</span>{subject.name}</li>)}</ul></section>
 <section className={s.guideSection}><h2>Plan your Paper 2 preparation</h2><ol className={s.guideList}><li>Confirm your subject code and download the official syllabus.</li><li>Divide the syllabus into units, prioritise weak topics and keep a revision record.</li><li>Attempt published subject-specific previous year papers and mock tests when available; review mistakes and timing.</li></ol><div className={s.guideLinks}><Link href="/exams/ugc-net">Check available UGC NET practice</Link><Link href="/exams/ugc-net/paper-1">Prepare for Paper 1</Link></div></section>
 </article>}
