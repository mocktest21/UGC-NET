"use client";
import {useState,type ReactNode} from "react";
import {usePathname} from "next/navigation";
import StudentWorkspaceHeader,{MobileHeaderContext,type MobileHeaderInfo} from "./StudentWorkspaceHeader";
const routes=["/dashboard","/analytics","/practice","/practice/build-test","/practice/result","/live-test","/live-test/leaderboard","/personal-notebook","/profile","/profile/notifications","/profile/support","/mentorship"];
export default function PersistentMobileHeader({children}:{children:ReactNode}){
 const path=usePathname(),[info,setInfo]=useState<MobileHeaderInfo|null>(null);
 const active=routes.includes(path);
 const current=info?.path===path?info:null;
 return <MobileHeaderContext.Provider value={setInfo}><div className={active?"mb-mobile-workspace":"mb-mobile-workspace-inactive"}>{active&&<div className="mb-persistent-mobile-header"><StudentWorkspaceHeader persistent name={current?.name} proPreview={current?.proPreview??false}/></div>}<div className="mb-mobile-workspace-content">{children}</div></div></MobileHeaderContext.Provider>;
}
