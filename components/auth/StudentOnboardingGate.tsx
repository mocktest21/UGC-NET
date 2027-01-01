"use client";
import {useActionToast} from "@/components/ui/ActionToasts";
import {useEffect,useState,type ReactNode} from "react";
import Link from "next/link";
import {usePathname,useRouter} from "next/navigation";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import {readExamWorkspace,primaryExam} from "@/lib/student/exam-workspace";
import {verifiedStudentForRead,navigationRead,invalidateStudentNavigation} from "@/lib/student/navigation-cache";
import StudentWorkspaceHeader from "@/components/navigation/StudentWorkspaceHeader";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import "@/components/exam/exam-picker.css";
const publicPaths=["/","/about","/contact","/terms","/privacy","/login","/signup","/forgot-password","/reset-password","/onboarding"];
const legacyPaths=["/dashboard","/practice","/practice/build-test","/analytics","/personal-notebook","/live-test"];
const pendingUniversalPaths:string[]=[];
export default function StudentOnboardingGate({children}:{children:ReactNode}){
 const path=usePathname(),router=useRouter(),[state,setState]=useState<{path:string;kind:"checking"|"ready"|"blocked"|"error";name?:string}>({path:"",kind:"checking"}),[rev,setRev]=useState(0);
 const toast=useActionToast();
 const isPublic=publicPaths.includes(path)||path==="/exams"||path.startsWith("/exams/")||path.startsWith("/admin")||path.startsWith("/auth");
 const legacy=legacyPaths.includes(path);
 useEffect(()=>{if(isPublic)return;let active=true;setState({path,kind:"checking"});async function check(){try{const db=createSupabaseBrowserClient();const {data,error}=await verifiedStudentForRead(db);if(!active)return;if(error||!data.user){if(!data.user&&!error)toast({title:"Sign in to continue",detail:"Please log in to access your workspace.",tone:"info",key:"sign-in-required",targetPath:"/login"});router.replace("/login");return}if(data.user.app_metadata?.role==="admin"){setState({path,kind:"ready"});return}if(data.user.user_metadata?.onboarding_completed!==true){router.replace("/onboarding");return}if(legacy){const w=await navigationRead(db,data.user.id,"exam-workspace",()=>readExamWorkspace(db),15000);if(!active)return;const e=primaryExam(w);if(!e||(pendingUniversalPaths.includes(path)&&e.code!=="UGC_NET")){setState({path,kind:"blocked",name:e?.name});return}}setState({path,kind:"ready"})}catch{if(active)setState({path,kind:"error"})}}void check();return()=>{active=false}},[path,isPublic,legacy,router,rev,toast]);
 if(isPublic||!legacy)return <>{children}</>;
 if(state.path!==path||state.kind==="checking")return <><StudentWorkspaceHeader/><MockMasterLoading variant="workspace" title="Preparing your exam workspace…"/></>;
 if(state.kind==="ready")return <>{children}</>;
 return <><StudentWorkspaceHeader/><main className="mb-exam-guard"><h1>{state.kind==="error"?"Exam workspace unavailable":state.name?state.name+" workspace is not ready yet":"Choose your primary exam"}</h1><p>{state.kind==="error"?"We could not verify your exam. Please retry.":state.name?"This module is still being connected to the selected exam. Your existing data is safe; we will not display or start a test from another exam.":"Choose an available exam in your profile to continue."}</p><Link href="/profile?exam=1">Manage exams</Link>{state.kind==="error"&&<button onClick={()=>{invalidateStudentNavigation(createSupabaseBrowserClient());setRev(v=>v+1)}}>Retry</button>}</main></>;
}
