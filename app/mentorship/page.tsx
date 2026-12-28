import type {Metadata} from "next";
import {Suspense} from "react";
import StudentWorkspaceHeader from "@/components/navigation/StudentWorkspaceHeader";
import MentorshipClient from "./MentorshipClient";
import "./mentorship.css";

export const metadata:Metadata={title:"Mentorship | Mock Buddy",description:"Explore individual mentorship and academic guidance."};
export default function MentorshipPage(){
 return <main className="mb-mentor-page"><StudentWorkspaceHeader/><Suspense fallback={<section className="mb-mentor-wrap"><p role="status">Loading mentorship…</p></section>}><MentorshipClient/></Suspense></main>;
}
