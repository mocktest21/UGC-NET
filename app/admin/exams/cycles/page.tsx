"use client";
import dynamic from "next/dynamic";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
const Workspace=dynamic(()=>import("./CycleWorkspace"),{ssr:false,loading:()=> <MockMasterLoading variant="admin" title="Loading exam cycles"/>});
export default function Page(){return <Workspace/>;}
