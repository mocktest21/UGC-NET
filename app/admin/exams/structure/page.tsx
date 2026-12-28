"use client";
import dynamic from "next/dynamic";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
const AcademicWorkspace=dynamic(()=>import("./AcademicWorkspace"),{ssr:false,loading:()=> <MockMasterLoading variant="admin" title="Loading academic structure"/>});
export default function Page(){return <AcademicWorkspace/>;}
