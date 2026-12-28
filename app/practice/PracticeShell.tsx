"use client";
import type {ReactNode} from "react";
import StudentWorkspaceHeader from "@/components/navigation/StudentWorkspaceHeader";
import theme from "@/app/styles/design-system.module.css";
import h from "@/app/dashboard/dashboard-home.module.css";
import s from "./practice-centre.module.css";
export default function PracticeShell({children}:{children:ReactNode}){
 return <div className={`${theme.theme} ${h.page} ${s.shell}`}><StudentWorkspaceHeader/>{children}</div>;
}
