"use client";
import {useActionToast} from "@/components/ui/ActionToasts";

import {useEffect,useRef,useState} from "react";
import {useSmartField,FormSpinner} from "@/components/ui/SmartFormFeedback";
import {useRouter} from "next/navigation";
import Link from "next/link";
import {UserRound,BookOpen,GraduationCap,CalendarDays,ShieldCheck,Edit3,Save,ArrowLeft,ArrowRight,Crown,Receipt,Settings,Headphones,ChevronRight,LogOut,LockKeyhole,Bell,Trash2,Mail,FileText} from "lucide-react";
import {InstallAppCard} from "@/components/pwa/PwaProvider";
import StudentWorkspaceHeader from "@/components/navigation/StudentWorkspaceHeader";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import "./profile.css";
import ExamPicker from "@/components/exam/ExamPicker";
import {readExamWorkspace,saveExamWorkspace,primaryExam,initialEnrollment,selectableSubjects,validSelection,type ExamWorkspace,type Enrollment} from "@/lib/student/exam-workspace";
import ProfileProCard,{type ProfileMembership,previewMembership} from "./ProfileProCard";

type Section="overview"|"personal"|"exam"|"subscription"|"payments"|"settings"|"help";
type ProfileMenuItem={id:Exclude<Section,"overview">;title:string;description:string;Icon:typeof UserRound};
const groups:{title:string;items:ProfileMenuItem[]}[]=[
 {title:"Your Account",items:[{id:"personal" as const,title:"Personal Information",description:"Manage personal details",Icon:UserRound},{id:"exam" as const,title:"Exam Preferences",description:"Subject and exam goals",Icon:GraduationCap}]},
 {title:"Membership & Payments",items:[{id:"subscription" as const,title:"My Subscription",description:"Plan and validity",Icon:Crown},{id:"payments" as const,title:"Payment History",description:"Transactions and receipts",Icon:Receipt}]},
 {title:"Settings & Support",items:[{id:"settings" as const,title:"Account Settings",description:"Security and privacy",Icon:Settings},{id:"help" as const,title:"Help & Support",description:"Get help with Mock Buddy",Icon:Headphones}]}
];
type Subject={id:string;name:string};
type FormState={name:string;phone:string;subjectId:string;category:string;isPwd:boolean;goal:string;cycle:string};
const initial:FormState={name:"",phone:"",subjectId:"",category:"",isPwd:false,goal:"",cycle:""};

export default function StudentProfilePage(){
 const router=useRouter();
 const toast=useActionToast();
 const [loading,setLoading]=useState(true);
 const [membership,setMembership]=useState<ProfileMembership>({status:"unavailable"});
 const [membershipPreview,setMembershipPreview]=useState(false);
 const [saving,setSaving]=useState(false);
 const saveLock=useRef(false);
 const nameField=useSmartField({trimRequired:true,requiredMessage:"Enter your name.",validMessage:"Name entered"});
 const [error,setError]=useState("");
 const [success,setSuccess]=useState("");
 const [editing,setEditing]=useState(false);
 const [section,setSection]=useState<Section>("overview");
 const [loaded,setLoaded]=useState(false);
 const [signingOut,setSigningOut]=useState(false);
 const [email,setEmail]=useState("");
 const [subjects,setSubjects]=useState<Subject[]>([]);
 const [workspace,setWorkspace]=useState<ExamWorkspace|null>(null),[enrollments,setEnrollments]=useState<Enrollment[]>([]),[primary,setPrimary]=useState("");
 const activeExam=workspace?primaryExam(workspace):null;const net=activeExam?.code==="UGC_NET";const draftExam=workspace?.exams.find(e=>e.id===primary);const categories=draftExam?.categories||[],goals=draftExam?.qualification_goals||[],cycles=draftExam?.target_cycles||[];
 const [form,setForm]=useState<FormState>(initial);
 const [saved,setSaved]=useState<FormState>(initial);

 useEffect(()=>{const value=new URLSearchParams(window.location.search).get("previewPro");if(new URLSearchParams(window.location.search).get("exam")==="1"){setSection("exam");setEditing(true)}if(value==="active"||value==="expiring"||value==="expired"||value==="free"){setMembership(previewMembership(value));setMembershipPreview(true)}void load();},[]);
 async function load(){
  setLoading(true);setLoaded(false);setError("");
  try{
   const db=createSupabaseBrowserClient();
   const {data:{user},error:authError}=await db.auth.getUser();
   if(authError||!user){router.replace("/login");return;}
   const meta=user.user_metadata||{};
   setEmail(user.email||"");
   const w=await readExamWorkspace(db);const exam=primaryExam(w);const pref=exam;
   setWorkspace(w);setEnrollments(initialEnrollment(w));setPrimary(w.primary_exam_id||"");setSubjects(exam?selectableSubjects(exam):[]);
   const emailName=(user.email||"").split("@")[0].replace(/[._-]+/g," ").replace(/\b\w/g,ch=>ch.toUpperCase());
   const profileName=String(meta.full_name||meta.name||meta.fullName||emailName||"Student").trim();
   const next:FormState={name:profileName||emailName||"Student",phone:meta.phone_number||meta.phone||"",subjectId:pref?.selected_subject_id||"",category:pref?.category||"",isPwd:Boolean(pref?.is_pwd),goal:pref?.qualification_goal||"",cycle:pref?.target_exam_cycle||""};
   setForm(next);setSaved(next);setLoaded(true);
  }catch(e:any){setError(e?.message||"Profile could not be loaded.");}
  finally{setLoading(false);}
 }

 function open(next:Section,edit=false){
  if(saving||signingOut)return;
  nameField.reset();setSection(next);setForm(saved);if(workspace){setEnrollments(initialEnrollment(workspace));setPrimary(workspace.primary_exam_id||"")}setEditing(edit);setError("");setSuccess("");
  window.scrollTo(0,0);
 }
 async function save(){
  if(saveLock.current||!loaded||saving||!editing||(section!=="personal"&&section!=="exam"))return;
  if(section==="personal"&&!form.name.trim()){setError("Please enter your name.");return;}
  saveLock.current=true;setSaving(true);setError("");setSuccess("");
  try{
   const db=createSupabaseBrowserClient();
   const {data:{user},error:authError}=await db.auth.getUser();
   if(authError||!user)throw authError||new Error("Please log in again.");
   if(section==="personal"){
    const next={...saved,name:form.name.trim(),phone:form.phone.trim()};
    const {error:updateError}=await db.auth.updateUser({data:{full_name:next.name,phone_number:next.phone}});
    if(updateError)throw updateError;
    setSaved(next);setForm(next);
   }else{
    if(!workspace||!validSelection(workspace,primary,enrollments))throw Error("Select a primary exam and required subjects.");
    const next={...saved,subjectId:enrollments.find(x=>x.exam_id===primary)?.subject_id||"",category:form.category,isPwd:form.isPwd,goal:form.goal,cycle:form.cycle};
    const newPrimary=workspace.exams.find(e=>e.id===primary);
    const w=await saveExamWorkspace(db,primary,enrollments,{category:next.category,is_pwd:next.isPwd,qualification_goal:next.goal,target_exam_cycle:next.cycle});
    setWorkspace(w);setEnrollments(initialEnrollment(w));setPrimary(w.primary_exam_id||"");setSubjects(primaryExam(w)?selectableSubjects(primaryExam(w)!):[]);
    const switched=primary!==workspace.primary_exam_id;
    // Keep existing preference metadata mirror for older consumers.
    const {error:updateError}=await db.auth.updateUser({data:{exam_preference:newPrimary?.name||"",paper2_subject_id:newPrimary?.code==="UGC_NET"?next.subjectId:null,category:next.category||null,is_pwd:next.isPwd,qualification_goal:next.goal||null,target_attempt:next.cycle||null}});
    setSaved(next);setForm(next);
    if(updateError){setEditing(false);setError("Exam preferences saved, but account metadata could not be synced. Please try again.");return;}if(switched){window.location.assign("/dashboard");return;}
   }
   setEditing(false);toast({title:section==="personal"?"Profile updated":"Exam preferences updated",key:"profile-save"});
  }catch(e:any){setError(e?.message||"Changes could not be saved.");}
  finally{saveLock.current=false;setSaving(false);}
 }
 async function logout(){
  if(signingOut||saving)return;
  setSigningOut(true);setError("");
  try{const {error}=await createSupabaseBrowserClient().auth.signOut();if(error)throw error;router.replace("/login");}
  catch(e:any){setError(e?.message||"Could not log out. Try again.");setSigningOut(false);}
 }
 if(loading)return <MockMasterLoading variant="workspace" mascot="personal-space-buddy" title="Preparing your personal space" message="Your preparation. Your journey."/>;
 const subjectName=subjects.find(s=>s.id===saved.subjectId)?.name||"Not selected";
 const initials=saved.name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join("").toUpperCase()||"S";
 const title=section==="overview"?"My Profile":groups.flatMap(g=>g.items).find(i=>i.id===section)?.title||"My Profile";
 const field=(label:string,value:string)=><div className="mb-profile-field"><dt>{label}</dt><dd>{value||"Not provided"}</dd></div>;
 const change=<K extends keyof FormState,>(key:K,value:FormState[K])=>setForm(v=>({...v,[key]:value}));
 const edit=()=>{nameField.reset();setForm(saved);if(workspace){setEnrollments(initialEnrollment(workspace));setPrimary(workspace.primary_exam_id||"")}setEditing(true);setError("");setSuccess("")};
 const cancel=()=>{nameField.reset();setForm(saved);if(workspace){setEnrollments(initialEnrollment(workspace));setPrimary(workspace.primary_exam_id||"")}setEditing(false);setError("");};
 const formActions=<div className="mb-profile-form-actions"><button className="mb-profile-outline" type="button" disabled={saving} onClick={cancel}>Cancel</button><button className="mb-profile-primary" type="submit" disabled={saving||(section==="personal"&&!form.name.trim())}>{saving?<FormSpinner/>:<Save size={15}/>} {saving?"Saving…":"Save changes"}</button></div>;
 return <div className="mb-profile-page">
 <StudentWorkspaceHeader name={saved.name||"Student"} proPreview={membershipPreview&&(membership.status==="active"||membership.status==="expiring")}/>
 <main className="mb-profile-content">
 {section!=="overview"&&<button className="mb-profile-back" onClick={()=>open("overview")} disabled={saving} type="button"><ArrowLeft size={15}/>Back to My Profile</button>}
 <div className="mb-profile-heading"><h1>{title}</h1>{section==="overview"&&<p>Manage your account and preparation preferences.</p>}</div>
 {membershipPreview&&<div className="mb-profile-preview-note" role="note">Membership design preview — sample status and dates, no actual subscription. <Link href="/profile">Exit preview</Link></div>}
 {error&&<div role="alert" className="mb-profile-alert error">{error}</div>}{success&&<div role="status" className="mb-profile-alert success mb-smart-success">{success}</div>}
 {!loaded?<section className="mb-profile-card mb-profile-empty"><h2>Unable to load profile</h2><button className="mb-profile-primary" onClick={()=>void load()}>Try again</button></section>:section==="overview"?<>
 <div className="mb-profile-hub"><div className="mb-profile-top">
 <section className="mb-profile-identity">
  <div className="mb-profile-name-row"><span className={`mb-profile-avatar${membership.status==="active"||membership.status==="expiring"?" mb-profile-avatar-pro":""}`}>{initials}</span><div className="mb-profile-name"><h2>{saved.name||"Student"}{(membership.status==="active"||membership.status==="expiring")&&<span className="mb-profile-pro-badge"><Crown size={11}/>PRO</span>}</h2><p>{email||"Email not provided"}</p><small>{activeExam?activeExam.name+" Aspirant":"Choose your exam"}</small></div><button className="mb-profile-edit-icon" type="button" aria-label="Edit personal information" title="Edit profile" onClick={()=>open("personal",true)}><Edit3 size={17}/></button></div>
  <div className="mb-profile-exam-strip"><div><BookOpen size={19}/><span><small>{net?"Paper 2 Subject":"Preferred Subject"}</small><strong>{subjectName}</strong></span></div><div><CalendarDays size={19}/><span><small>Target Cycle</small><strong>{saved.cycle||"Not selected"}</strong></span></div></div>
 </section>
 <ProfileProCard membership={membership} onAction={()=>open("subscription")}/>
 <div className="mb-profile-logout-row mb-profile-logout-desktop"><button type="button" className="mb-profile-logout" disabled={signingOut} onClick={()=>void logout()}><LogOut size={17}/>{signingOut?"Logging out…":"Log Out"}</button></div>
 </div>
 <div className="mb-profile-groups">{groups.map(g=><section className="mb-profile-group" key={g.title}><h2>{g.title}</h2><div className="mb-profile-card mb-profile-menu">{g.items.map(({id,title,description,Icon})=><button type="button" key={id} onClick={()=>open(id)}><span className="mb-profile-menu-icon"><Icon size={21}/></span><span className="mb-profile-menu-copy"><strong>{title}</strong><small>{description}</small></span><ChevronRight size={16} className="mb-profile-chevron"/></button>)}</div></section>)}</div>
 <InstallAppCard/>
 <div className="mb-profile-logout-row mb-profile-logout-mobile"><button type="button" className="mb-profile-logout" disabled={signingOut} onClick={()=>void logout()}><LogOut size={17}/>{signingOut?"Logging out…":"Log Out"}</button></div>
 </div>
 </>:<div className="mb-profile-detail">
 {section==="personal"&&<section className="mb-profile-card mb-profile-detail-card"><div className="mb-profile-section-head"><h2>Personal Information</h2>{!editing&&<button className="mb-profile-outline" type="button" onClick={edit}><Edit3 size={15}/>Edit</button>}</div><div className="mb-profile-photo"><span className="mb-profile-avatar">{initials}</span><div><strong>Profile photo</strong><small>Initials shown by default. Photo uploads are not enabled yet.</small></div></div>{editing?<form className="mb-profile-form" aria-busy={saving} onSubmit={e=>{e.preventDefault();void save()}}><label>Full name<input required value={form.name} maxLength={150} autoComplete="name" onChange={e=>change("name",e.target.value)} {...nameField.props}/>{nameField.feedback}</label><label>Email address<input value={email} readOnly type="email" autoComplete="email"/></label><label>Mobile number<input value={form.phone} type="tel" maxLength={30} autoComplete="tel" onChange={e=>change("phone",e.target.value)}/></label>{formActions}</form>:<dl>{field("Full name",saved.name)}{field("Email address",email)}{field("Mobile number",saved.phone)}</dl>}</section>}
 {section==="exam"&&<section className="mb-profile-card mb-profile-detail-card"><div className="mb-profile-section-head"><h2>Exam Preferences</h2>{!editing&&<button className="mb-profile-outline" type="button" onClick={edit}><Edit3 size={15}/>Edit</button>}</div>{editing?<form className="mb-profile-form" aria-busy={saving} onSubmit={e=>{e.preventDefault();void save()}}>{workspace&&<ExamPicker workspace={workspace} rows={enrollments} primary={primary} disabled={saving} preserveEnrolled onChange={(rows,id)=>{setEnrollments(rows);if(id!==primary){const e=workspace.exams.find(x=>x.id===id);setForm(v=>({...v,subjectId:rows.find(x=>x.exam_id===id)?.subject_id||"",category:e?.category||"",isPwd:Boolean(e?.is_pwd),goal:e?.qualification_goal||"",cycle:e?.target_exam_cycle||""}));}setPrimary(id)}}/>}{draftExam&&<>{(categories.length>0||!!form.category)&&<label>Category<select value={form.category} onChange={e=>change("category",e.target.value)}><option value="">Select category</option>{Array.from(new Set([...categories,form.category].filter(Boolean))).map(x=><option key={x}>{x}</option>)}</select></label>}{(draftExam.code==="UGC_NET"||categories.length>0||form.isPwd)&&<label>PwBD<select value={form.isPwd?"yes":"no"} onChange={e=>change("isPwd",e.target.value==="yes")}><option value="no">No</option><option value="yes">Yes</option></select></label>}{(goals.length>0||!!form.goal)&&<label>Qualification goal<select value={form.goal} onChange={e=>change("goal",e.target.value)}><option value="">Select goal</option>{Array.from(new Set([...goals,form.goal].filter(Boolean))).map(x=><option key={x}>{x}</option>)}</select></label>}{(cycles.length>0||!!form.cycle)&&<label>Target exam cycle<select value={form.cycle} onChange={e=>change("cycle",e.target.value)}><option value="">Select target cycle</option>{Array.from(new Set([...cycles,form.cycle].filter(Boolean))).map(x=><option key={x}>{x}</option>)}</select></label>}</>}{formActions}</form>:<dl>{field("Primary exam",activeExam?.name||"Not selected")}{field("Selected exams",workspace?.exams.filter(e=>e.enrolled).map(e=>e.name).join(", ")||"Not selected")}{field(net?"Paper 2 subject":"Preferred subject",subjectName)}{(activeExam?.target_cycles?.length||saved.cycle)?field("Target exam cycle",saved.cycle):null}{(activeExam?.qualification_goals?.length||saved.goal)?field("Qualification goal",net&&saved.goal==="Both"?"JRF + Assistant Professor":saved.goal):null}{(activeExam?.categories?.length||saved.category)?field("Category",saved.category):null}{(net||activeExam?.categories?.length||saved.isPwd)?field("PwBD",saved.isPwd?"Yes":"No"):null}</dl>}</section>}
 {section==="subscription"&&<section className="mb-profile-card mb-profile-empty"><Crown size={34}/><h2>{membershipPreview?"Membership preview":"Mock Buddy PRO — coming soon"}</h2><p>{membershipPreview?"This is a visual preview. Membership management, renewal and payments are not connected.":"Explore PRO plans and benefits when memberships launch. No paid plans are available to purchase yet."}</p></section>}
 {section==="payments"&&<section className="mb-profile-card mb-profile-empty"><Receipt size={34}/><h2>Payment history</h2><p>Transactions and receipts will be available when payments are connected.</p></section>}
 {section==="settings"&&<section className="mb-profile-card mb-profile-menu mb-profile-detail-card"><Link href="/forgot-password"><span className="mb-profile-menu-icon"><LockKeyhole size={19}/></span><span className="mb-profile-menu-copy"><strong>Change Password</strong><small>Use secure email recovery</small></span><ChevronRight size={16}/></Link><Link href="/profile/notifications?settings=1"><span className="mb-profile-menu-icon"><Bell size={19}/></span><span className="mb-profile-menu-copy"><strong>Notification Preferences</strong><small>Manage your updates</small></span><ChevronRight size={16}/></Link><Link href="/privacy"><span className="mb-profile-menu-icon"><ShieldCheck size={19}/></span><span className="mb-profile-menu-copy"><strong>Privacy Settings</strong><small>Read our privacy policy</small></span><ChevronRight size={16}/></Link><Link href="/contact"><span className="mb-profile-menu-icon mb-profile-danger"><Trash2 size={19}/></span><span className="mb-profile-menu-copy"><strong>Delete Account</strong><small>Contact support to request deletion</small></span><ChevronRight size={16}/></Link></section>}
 {section==="help"&&<section className="mb-profile-card mb-profile-menu mb-profile-detail-card">{[{href:"/profile/support",title:"Support Centre",description:"Report problems, track tickets and share feedback",Icon:Headphones},{href:"/profile/question-reports",title:"My Question Reports",description:"Track reported questions",Icon:FileText},{href:"/contact",title:"Contact Us",description:"Get help from our team",Icon:Mail},{href:"/about",title:"About Mock Buddy",description:"Learn about the platform",Icon:Headphones},{href:"/terms",title:"Terms & Conditions",description:"Platform terms",Icon:FileText},{href:"/privacy",title:"Privacy Policy",description:"How your data is handled",Icon:ShieldCheck}].map(({href,title,description,Icon})=><Link href={href} key={href}><span className="mb-profile-menu-icon"><Icon size={19}/></span><span className="mb-profile-menu-copy"><strong>{title}</strong><small>{description}</small></span><ChevronRight size={16}/></Link>)}</section>}
 </div>}
 </main>
 </div>;
}
