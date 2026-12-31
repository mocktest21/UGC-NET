import type {Metadata} from "next";
import Link from "next/link";
import {ExamDetails} from "../../ExamDiscovery";
import {roadmap} from "../../exam-roadmap";
import {examGuides,publicMetadata,siteUrl} from "../../seo-content";
import s from "../../exam-seo.module.css";

export async function generateMetadata({params}:{params:Promise<{slug:string}>}):Promise<Metadata>{
 const {slug}=await params;
 const e=roadmap.find(x=>x.slug===slug),guide=examGuides[slug];
 return e&&guide?publicMetadata(guide.title,guide.description,"/exams/"+slug):{title:"Exam preparation | Mock Buddy",robots:{index:false,follow:true}};
}
export default async function Page({params}:{params:Promise<{slug:string}>}){
 const {slug}=await params;
 const exam=roadmap.find(x=>x.slug===slug),guide=examGuides[slug];
 if(!exam||!guide)return <ExamDetails slug={slug}/>;
 const breadcrumb={"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:[{ "@type":"ListItem",position:1,name:"Home",item:siteUrl+"/"},{ "@type":"ListItem",position:2,name:"Exams",item:siteUrl+"/exams"},{ "@type":"ListItem",position:3,name:exam.name,item:siteUrl+"/exams/"+slug}]};
 return <><ExamDetails slug={slug}/><article className={s.guide} aria-label={exam.name+" preparation guide"}>
  <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(breadcrumb).replace(/</g,"\\u003c")}}/>
  <section className={s.guideSection}><h2>How to prepare for {exam.name}</h2><ul className={s.guideList}>{guide.focus.map(f=><li key={f}>{f}</li>)}</ul><p>For the current syllabus, eligibility and examination rules, consult <a href={guide.official}>{guide.authority}</a>. Mock Buddy is independent of examination authorities.</p></section>
  {slug==="ugc-net"&&<section className={s.guideSection}><h2>UGC NET Paper 1 and Paper 2</h2><p>Prepare for the common paper and any subject listed in the official UGC syllabus directory. Actual practice content is published subject by subject.</p><div className={s.guideLinks}><Link href="/exams/ugc-net/paper-1">Paper 1 preparation and syllabus</Link><Link href="/exams/ugc-net/paper-2">All Paper 2 subjects and codes</Link></div></section>}
  <section className={s.guideSection}><h2>Explore Mock Buddy</h2><p>Custom practice, mock tests, previous year questions and performance insights depend on the questions and tests published for your exam.</p><div className={s.guideLinks}><Link href="/exams">Explore all exams</Link><Link href="/#sample">Try the sample quiz</Link><Link href="/#features">How Mock Buddy works</Link></div></section>
 </article></>;
}
