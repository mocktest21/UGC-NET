import type {Metadata} from "next";
import {ExamCatalogue} from "../ExamDiscovery";
export const metadata:Metadata={title:"Explore Exams | Mock Buddy",description:"Explore competitive exam preparation options on Mock Buddy, including UGC NET and upcoming examinations."};
export default function Page(){return <ExamCatalogue/>}
