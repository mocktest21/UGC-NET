"use client";
import {Inter} from "next/font/google";
import type {ReactNode} from "react";
import StudentWorkspaceHeader from "@/components/navigation/StudentWorkspaceHeader";
import theme from "@/app/styles/design-system.module.css";
import h from "@/app/dashboard/dashboard-home.module.css";
import s from "./practice-centre.module.css";
const inter=Inter({subsets:["latin"],display:"swap"});
export default function PracticeShell({children}:{children:ReactNode}){
 return <div className={`${theme.theme} ${inter.className} ${h.page} ${s.shell}`}><StudentWorkspaceHeader/>{children}</div>;
}
