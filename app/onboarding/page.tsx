"use client";
import {useSmartField} from "@/components/ui/SmartFormFeedback";
import BrandLogo from "@/components/brand/BrandLogo";


import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Inter } from "next/font/google";
import { ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, Flag, GraduationCap, Loader2, ShieldCheck, Target } from "lucide-react";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import theme from "@/app/styles/design-system.module.css";
import s from "./onboarding-redesign.module.css";
const inter=Inter({subsets:["latin"],display:"swap"});
const stepLabels=["Exam & subject","Qualification goal","Eligibility details","Review & start"];
const stepTitles=["Choose your focus.","Give your ambition a direction.","Make your preparation relevant.","Your roadmap starts here."];
const stepIntros=["Select the subject you want to prepare for. We’ll tailor your workspace around it.","Tell us the qualification you are working towards and your target exam cycle.","These details help match your profile with relevant historical qualification cutoffs where available.","Review your choices before we save your preparation profile."];
const stepIcons=[BookOpen,Target,ShieldCheck,Flag];
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import ExamPicker from "@/components/exam/ExamPicker";
import {readExamWorkspace,saveExamWorkspace,initialEnrollment,validSelection,type ExamWorkspace,type Enrollment} from "@/lib/student/exam-workspace";
import type { SupabaseClient } from "@supabase/supabase-js";

type Subject = { id: string; name: string; code: string | null };
const targetAttempts = ["December 2026", "June 2027", "December 2027", "June 2028"];
const categories = ["General", "EWS", "OBC-NCL", "SC", "ST"];
const qualificationGoals = ["Assistant Professor", "JRF", "Both"];

export default function OnboardingPage() {
  const router = useRouter();
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [workspace,setWorkspace]=useState<ExamWorkspace|null>(null),[enrollments,setEnrollments]=useState<Enrollment[]>([]),[primary,setPrimary]=useState("");
  const primaryRow=workspace?.exams.find(e=>e.id===primary);const net=primaryRow?.code==="UGC_NET";const subjectId=enrollments.find(e=>e.exam_id===primary)?.subject_id||"";
  const [targetAttempt, setTargetAttempt] = useState("June 2027");
  const [category, setCategory] = useState("");
  const [isPwd, setIsPwd] = useState(false);
  const [qualificationGoal, setQualificationGoal] = useState("Both");
  const [step,setStep]=useState(0);
  const [mobile,setMobile]=useState("");
  const mobileField=useSmartField({requiredMessage:"Enter your mobile number.",invalidMessage:"Enter a valid 10-digit Indian mobile number.",validMessage:"Mobile number format looks good"});
  const [needsMobile,setNeedsMobile]=useState(false);
  const [ready,setReady]=useState(false);
  const [completed,setCompleted]=useState(false);
  const submitting=useRef(false);
  const titleRef=useRef<HTMLHeadingElement>(null);
  const moved=useRef(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const client = createSupabaseBrowserClient();
        if (!active) return;
        setSupabase(client);
        const { data: { user } } = await client.auth.getUser();
        if (!active) return;
        if (!user) { router.replace("/login"); return; }
        if (user.user_metadata?.onboarding_completed === true) { router.replace("/dashboard"); return; }

        const phone=String(user.user_metadata?.phone_number||user.user_metadata?.phone||"").trim().replace(/^\+91/,"");
        const validPhone=/^[6-9][0-9]{9}$/.test(phone);
        setNeedsMobile(!validPhone);setMobile(validPhone?phone:"");
        const w=await readExamWorkspace(client);
        if(!active)return;
        const existing=initialEnrollment(w),first=w.exams[0];
        const rows=existing.length?existing:first?[{exam_id:first.id,subject_id:null}]:[];
        setWorkspace(w);setEnrollments(rows);setPrimary(w.primary_exam_id||rows[0]?.exam_id||"");
        setReady(w.exams.length>0);if(!w.exams.length)setError("No active exams are available yet.");
        const savedAttempt=user.user_metadata?.target_attempt;
        if(targetAttempts.includes(savedAttempt)) setTargetAttempt(savedAttempt);
        setCategory(categories.includes(user.user_metadata?.category) ? user.user_metadata.category : "");
        setIsPwd(user.user_metadata?.is_pwd === true);
        setQualificationGoal(qualificationGoals.includes(user.user_metadata?.qualification_goal) ? user.user_metadata.qualification_goal : "Both");
        setLoading(false);
      } catch (e) {
        if (active) { setError(e instanceof Error ? e.message : "Unable to initialise your profile."); setLoading(false); }
      }
    })();
    return () => { active = false; };
  }, [router]);

  useEffect(()=>{if(moved.current) titleRef.current?.focus();},[step,completed]);
  function goTo(next:number){moved.current=true;setError("");setStep(next);}
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(submitting.current||completed||!ready) return;
    if(step<3){
      if(step===0&&needsMobile&&!/^[6-9][0-9]{9}$/.test(mobile)){setError("Enter a valid 10-digit mobile number.");return;}
      if(step===0&&(!workspace||!validSelection(workspace,primary,enrollments))){setError("Select your exams, one primary exam and any required subject.");return;}
      if(step===1&&net&&(!qualificationGoals.includes(qualificationGoal)||!targetAttempts.includes(targetAttempt))){setError("Choose your goal and target cycle.");return;}
      if(step===2&&net&&!categories.includes(category)){setError("Choose your category to continue.");return;}
      goTo(step+1);return;
    }
    setError("");
    if (!supabase) { setError("Supabase is not available. Please refresh and try again."); return; }
    if(!workspace||!validSelection(workspace,primary,enrollments)){setError("Choose your primary exam and required subject.");return;}
    if(needsMobile&&!/^[6-9][0-9]{9}$/.test(mobile)){setError("Enter a valid 10-digit mobile number.");goTo(0);return;}
    if(net&&!category){setError("Please select your category.");return;}
    submitting.current=true;
    setSaving(true);
    try {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) { setError(userError?.message || "Please log in again."); setSaving(false); return; }
    await saveExamWorkspace(supabase,primary,enrollments,net?{category,is_pwd:isPwd,qualification_goal:qualificationGoal,target_exam_cycle:targetAttempt}:undefined);
    const { error: metadataError } = await supabase.auth.updateUser({data:{...(needsMobile?{phone_number:"+91"+mobile}:{}),onboarding_completed:true,exam_preference:primaryRow?.name||"",...(net?{paper2_subject_id:subjectId,target_attempt:targetAttempt,category,is_pwd:isPwd,qualification_goal:qualificationGoal}:{})}});
    if (metadataError) { setError(metadataError.message); setSaving(false); return; }
    moved.current=true;
    setCompleted(true);
    } catch {setError("Unable to save your details. Please check your connection and try again.");}
    finally {submitting.current=false;setSaving(false);}
  }

  if(loading)return <MockMasterLoading title="Loading your exam and subjects…"/>;
  const Icon=stepIcons[step];
  const selectedSubject=primaryRow?.papers.flatMap(p=>p.subjects).find(subject=>subject.id===subjectId);
  return <main className={`${theme.theme} ${inter.className} ${s.page}`}>
    <header className={s.header}><Link href="/" className={s.brand}><BrandLogo size="nav"/></Link><span className={s.headerNote}>A Buddy for Every Attempt.</span></header>
    {loading||!ready?<section className={`${s.card} ${s.center}`}>
      <div className={s.icon}>{loading?<Loader2 size={24} className={s.spinner} aria-hidden="true"/>:<BookOpen size={24} aria-hidden="true"/>}</div>
      <h1 className={s.title}>{loading?"Preparing your workspace…":"Let’s try that again."}</h1>
      {loading?<p className={s.intro} role="status">Loading your exam and available subjects.</p>:<><p className={s.error} role="alert">{error||"Your preparation profile could not be loaded."}</p><button type="button" className={s.button} onClick={()=>window.location.reload()}>Try again</button></>}
    </section>:<div className={s.layout}>
      <aside className={s.rail}><Flag size={28} aria-hidden="true"/><h2>Small decisions.<br/>A clearer path.</h2><p>Let’s build a preparation profile around the exam goals that matter to you.</p><ol className={s.railSteps}>{stepLabels.map((label,i)=><li key={label} aria-current={!completed&&i===step?"step":undefined} className={completed||i<step?s.railDone:undefined}><span className={s.railNumber}>{completed||i<step?<Check size={17} aria-label="Completed"/>:i+1}</span>{label}</li>)}</ol><p className={s.railFooter}>You can update your preferences later from your profile.</p></aside>
      <section className={s.card} aria-labelledby="onboarding-title">
        <div className={s.progressHead}><span>{completed?"Profile saved":"STEP "+(step+1)+" OF 4"}</span><span>{completed?"Ready to begin":stepLabels[step]}</span></div>
        <div className={s.progress} role="progressbar" aria-label="Profile setup progress" aria-valuemin={0} aria-valuemax={4} aria-valuenow={completed?4:step}><span data-active={completed||step>=0}/><span data-active={completed||step>=1}/><span data-active={completed||step>=2}/><span data-active={completed||step>=3}/></div>
        {completed?<div className={s.scene}><div className={s.icon}><CheckCircle2 size={28} aria-hidden="true"/></div><h1 ref={titleRef} tabIndex={-1} id="onboarding-title" className={s.title}>Your first milestone is complete.</h1><p className={s.intro}>Your preparation profile is saved. Now it’s time to put your ambition into action.</p><div className={s.callout}><Target size={20} aria-hidden="true"/><span>{primaryRow?.name}{selectedSubject?" · "+selectedSubject.name:""}{net?" · "+qualificationGoal+" · "+targetAttempt:""}</span></div><div className={s.actions}><button className={s.button} type="button" onClick={()=>{router.replace("/dashboard");router.refresh();}}>Enter my dashboard <ArrowRight size={18} aria-hidden="true"/></button></div></div>:
        <form onSubmit={handleSubmit} aria-busy={saving}>
          <div key={step} className={s.scene}>
            <div className={s.icon}><Icon size={25} aria-hidden="true"/></div>
            <h1 ref={titleRef} tabIndex={-1} className={s.title} id="onboarding-title">{stepTitles[step]}</h1><p className={s.intro}>{stepIntros[step]}</p>
            {step===0&&needsMobile&&<div className={s.field}><label className={s.label} htmlFor="onboarding-mobile">Mobile number (+91)</label><input id="onboarding-mobile" className={s.select} type="tel" inputMode="numeric" autoComplete="tel-national" pattern="[6-9][0-9]{9}" maxLength={10} required value={mobile} onChange={e=>setMobile(e.target.value)} placeholder="10-digit mobile number" {...mobileField.props}/>{mobileField.feedback}</div>}
            {step===0&&workspace&&<ExamPicker workspace={workspace} rows={enrollments} primary={primary} disabled={saving} onChange={(rows,id)=>{setEnrollments(rows);setPrimary(id)}}/>}
            {step===1&&!net&&<p className={s.help}>Your preparation will follow the selected primary exam. No UGC NET qualification goal is required.</p>}{step===1&&net&&<><fieldset className={s.field}><legend className={s.label}>Qualification target</legend><div className={s.choices}>{qualificationGoals.map(goal=><label key={goal} className={s.choice}><input type="radio" name="goal" checked={qualificationGoal===goal} onChange={()=>setQualificationGoal(goal)} required/><span>{goal}</span></label>)}</div></fieldset><div className={s.field}><label htmlFor="attempt" className={s.label}>Target exam cycle</label><select id="attempt" className={s.select} value={targetAttempt} onChange={e=>setTargetAttempt(e.target.value)} required>{targetAttempts.map(attempt=><option key={attempt}>{attempt}</option>)}</select></div></>}
            {step===2&&!net&&<p className={s.help}>No additional eligibility details are required for this exam at this stage.</p>}{step===2&&net&&<><div className={s.field}><label htmlFor="category" className={s.label}>Your category</label><select id="category" className={s.select} value={category} onChange={e=>setCategory(e.target.value)} required><option value="">Select your category</option>{categories.map(value=><option key={value}>{value}</option>)}</select></div><fieldset className={s.field}><legend className={s.label}>Do you belong to the PwBD category?</legend><div className={s.choices}>{[false,true].map(value=><label className={s.choice} key={String(value)}><input type="radio" name="pwd" checked={isPwd===value} onChange={()=>setIsPwd(value)}/><span>{value?"Yes":"No"}</span></label>)}</div></fieldset><p className={s.help}>These details are used for relevant benchmark selection, not as a guarantee of qualification. See our <Link href="/privacy">Privacy Policy</Link>.</p></>}
            {step===3&&<><dl className={s.review}>{[["Primary exam",primaryRow?.name||"Not selected"],["Selected exams",enrollments.map(r=>workspace?.exams.find(e=>e.id===r.exam_id)?.name).filter(Boolean).join(", ")],["Subject",selectedSubject?.name||"Not selected"],...(net?[["Qualification goal",qualificationGoal],["Target cycle",targetAttempt],["Category",category],["PwBD",isPwd?"Yes":"No"]]:[])].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><div className={s.callout}><Flag size={19} aria-hidden="true"/><span>Every purposeful practice session is a step towards your goal. Your actual progress will come from your attempts and revision.</span></div></>}
          </div>
          {error&&<p className={s.error} role="alert">{error}</p>}
          <div className={s.actions}><button className={s.back} type="button" disabled={step===0||saving} onClick={()=>goTo(step-1)}><ArrowLeft size={17} aria-hidden="true"/> Back</button><button className={s.button} type="submit" disabled={saving}>{saving?<><Loader2 className={s.spinner} size={18} aria-hidden="true"/> Saving…</>:<>{step===3?"Save my profile":"Continue"} <ArrowRight size={17} aria-hidden="true"/></>}</button></div>
        </form>}
      </section>
    </div>}
  </main>;
}
