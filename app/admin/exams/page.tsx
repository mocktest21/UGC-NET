"use client";
import dynamic from "next/dynamic";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
const ExamWorkspace=dynamic(()=>import("./ExamWorkspace"),{ssr:false,loading:()=> <MockMasterLoading variant="admin" title="Loading examinations…"/>});
export default function ExamPage(){return <ExamWorkspace/>;}
