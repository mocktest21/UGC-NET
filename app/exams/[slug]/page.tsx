import type {Metadata} from "next";
import {ExamDetails} from "../../ExamDiscovery";
import {roadmap} from "../../exam-roadmap";
export async function generateMetadata({params}:{params:Promise<{slug:string}>}):Promise<Metadata>{const {slug}=await params;const e=roadmap.find(x=>x.slug===slug);return e?{title:e.name+" | Mock Buddy",description:"Explore "+e.name+" preparation and check availability on Mock Buddy."}:{title:"Exam preparation | Mock Buddy",robots:{index:false,follow:true}}}
export default async function Page({params}:{params:Promise<{slug:string}>}){const {slug}=await params;return <ExamDetails slug={slug}/>}
