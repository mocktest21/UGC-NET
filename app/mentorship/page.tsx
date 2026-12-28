import type {Metadata} from "next";
import {Suspense} from "react";
import StudentWorkspaceHeader from "@/components/navigation/StudentWorkspaceHeader";
import MentorshipClient from "./MentorshipClient";
import "./mentorship.css";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";

export const metadata:Metadata={title:"Mentorship | Mock Buddy",description:"Explore individual mentorship and academic guidance."};
export default function MentorshipPage(){
 return <main className="mb-mentor-page"><StudentWorkspaceHeader/><Suspense fallback={<MockMasterLoading mascot="online-mentorship-buddy" title="Preparing your mentorship" message="The right guidance makes a difference."/>}><MentorshipClient/></Suspense></main>;
}
