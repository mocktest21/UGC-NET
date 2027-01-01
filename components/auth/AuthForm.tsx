"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, LockKeyhole, Mail, MailCheck, UserRound } from "lucide-react";
import { AuthShell, AuthFeedback, AuthSubmit } from "./AuthShell";
import {useSmartField,passwordGuide,PasswordGuide} from "@/components/ui/SmartFormFeedback";
import s from "./auth-redesign.module.css";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type AuthFormProps = { mode: "login" | "signup" };
const googleEnabled = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true";
function friendlyError(caught: unknown) {
  const e = caught as {code?:string;status?:number;message?:string}|null;
  if(e?.code==="invalid_credentials"||e?.message==="Invalid login credentials") return "That email and password combination didn't work. Check your details or reset your password.";
  if(e?.code==="email_not_confirmed") return "Verify your email before logging in. Check your inbox or spam folder.";
  if(e?.code==="weak_password") return "Choose a longer, less predictable password.";
  if(e?.status===429||e?.code==="over_email_send_rate_limit"||e?.code==="over_request_rate_limit") return "Too many requests. Please wait before trying again.";
  return "We couldn't complete your request. Check your connection and try again.";
}

export default function AuthForm({ mode }: AuthFormProps) {
  const isSignup = mode === "signup";
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [verificationEmail,setVerificationEmail]=useState("");
  const [cooldown,setCooldown]=useState(0);
  const [passwordSummary,setPasswordSummary]=useState({length:0,level:0});
  const fullNameField=useSmartField({trimRequired:true,minTrim:2,requiredMessage:"Enter your full name.",invalidMessage:"Enter your full name.",validMessage:"Name entered"});
  const emailField=useSmartField({requiredMessage:"Enter your email address.",invalidMessage:"Enter a valid email address.",validMessage:"Email format looks good"});
  const mobileField=useSmartField({requiredMessage:"Enter your mobile number.",invalidMessage:"Enter a valid 10-digit Indian mobile number.",validMessage:"Mobile number format looks good"});
  const passwordField=useSmartField({requiredMessage:"Enter your password.",invalidMessage:isSignup?"Use at least 8 characters.":"Check your password.",quietValid:true,describedBy:isSignup?"auth-password-help":undefined});
  const [googleLoading,setGoogleLoading]=useState(false);
  const busy=useRef(false);
  useEffect(()=>{
    if(new URLSearchParams(window.location.search).get("auth_error")==="callback") setError("Google sign-in could not be completed. Try again or continue with email.");
  },[]);
  useEffect(()=>{
    if(cooldown<=0) return;
    const timer=window.setTimeout(()=>setCooldown(n=>Math.max(0,n-1)),1000);
    return ()=>window.clearTimeout(timer);
  },[cooldown]);

  async function resend() {
    if(busy.current||cooldown>0||!verificationEmail) return;
    busy.current=true;setIsSubmitting(true);setError("");setNotice("");
    try {
      const {error}=await createSupabaseBrowserClient().auth.resend({type:"signup",email:verificationEmail,options:{emailRedirectTo:`${window.location.origin}/dashboard`}});
      if(error) throw error;
      setNotice("If verification is still needed, check your inbox for a new link.");setCooldown(60);
    } catch(e){setError(friendlyError(e));setCooldown(60);}
    finally{busy.current=false;setIsSubmitting(false);}
  }
  async function googleSignIn() {
    if(!googleEnabled||busy.current) return;
    busy.current=true;setGoogleLoading(true);setError("");
    try {
      const {error}=await createSupabaseBrowserClient().auth.signInWithOAuth({provider:"google",options:{redirectTo:`${window.location.origin}/auth/callback`}});
      if(error) throw error;
    } catch(e){setError(friendlyError(e));busy.current=false;setGoogleLoading(false);}
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busy.current) return;
    busy.current=true;
    setNotice("");
    setError("");
    setIsSubmitting(true);

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim().toLowerCase();
    const password = String(formData.get("password") ?? "");

    try {
      const supabase = createSupabaseBrowserClient();

      if (isSignup) {
        const fullName = String(formData.get("fullName") ?? "").trim();
        if(fullName.length<2){setError("Please enter your full name.");document.getElementById("auth-name")?.focus();return;}
        const mobile = String(formData.get("mobile") ?? "").trim();
        if(!/^[6-9][0-9]{9}$/.test(mobile)){setError("Enter a valid 10-digit Indian mobile number.");return;}
        const { data, error: authError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/dashboard`,
            data: {
              full_name: fullName,
              phone_number: `+91${mobile}`,
            },
          },
        });

        if (authError) throw authError;

        if (!data.session) {
          setVerificationEmail(email);setCooldown(60);setPasswordSummary({length:0,level:0});setShowPassword(false);fullNameField.reset();emailField.reset();mobileField.reset();passwordField.reset();
        } else {
          window.location.assign(data.user?.user_metadata?.onboarding_completed === true ? "/dashboard" : "/onboarding");
        }
      } else {
        const { data, error: authError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (authError) throw authError;
        window.location.assign(data.user?.user_metadata?.onboarding_completed === true ? "/dashboard" : "/onboarding");
      }
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      busy.current=false;
      setIsSubmitting(false);
    }
  }

  if(verificationEmail) return <AuthShell mode="signup" title="One step closer." intro="Verify your email to continue towards your preparation goals.">
    <div className={s.verify}>
      <div className={s.verifyIcon}><MailCheck size={34} aria-hidden="true"/></div>
      <p>Check your inbox for a confirmation link sent to:</p>
      <div className={s.emailDisplay}>{verificationEmail}</div>
      <p>If you already have an account, log in instead. Check your spam folder if the email hasn't arrived.</p>
      <AuthFeedback error={error} notice={notice}/>
      <button type="button" className={s.secondary} disabled={isSubmitting||cooldown>0} onClick={resend}>{isSubmitting?"Sending…":cooldown>0?`Resend available in ${cooldown}s`:"Resend verification email"}</button>
      <div className={s.verifyLinks}><Link className={s.textButton} href="/login">Go to login</Link><button className={s.textButton} type="button" disabled={isSubmitting} onClick={()=>{setVerificationEmail("");setError("");setNotice("");}}>Use another email</button></div>
    </div>
  </AuthShell>;
  return (
    <AuthShell mode={mode}
      title={isSignup ? "Create your account" : "Welcome back!"}
      intro={isSignup ? "Start preparing for free." : "Ready to continue your preparation?"}>
      {googleEnabled&&<div className={s.google}><button className={s.secondary} type="button" disabled={googleLoading||isSubmitting} onClick={googleSignIn}>{googleLoading?"Connecting…":"Continue with Google"}</button><div className={s.divider}>or continue with email</div></div>}
      <form className={s.form} onSubmit={handleSubmit} aria-busy={isSubmitting||googleLoading}>
        {isSignup && <div className={s.field}>
          <label className={s.label} htmlFor="auth-name">Full name</label>
          <div className={s.inputGroup}><UserRound size={19} aria-hidden="true"/><input id="auth-name" name="fullName" type="text" placeholder="Enter your full name" autoComplete="name" required minLength={2} {...fullNameField.props}/></div>{fullNameField.feedback}
        </div>}
        <div className={s.field}>
          <label className={s.label} htmlFor="auth-email">Email address</label>
          <div className={s.inputGroup}><Mail size={19} aria-hidden="true"/><input id="auth-email" name="email" type="email" placeholder="you@example.com" autoComplete="email" required {...emailField.props}/></div>{emailField.feedback}
        </div>
        {isSignup && <div className={s.field}>
          <label className={s.label} htmlFor="auth-mobile">Mobile number</label>
          <div className={s.inputGroup}><span className={s.country}>+91</span><input id="auth-mobile" name="mobile" type="tel" inputMode="numeric" placeholder="10-digit mobile number" autoComplete="tel-national" pattern="[6-9][0-9]{9}" maxLength={10} required {...mobileField.props}/></div>{mobileField.feedback}
        </div>}
        <div className={s.field}>
          <label className={s.label} htmlFor="auth-password">Password</label>
          <div className={s.inputGroup}>
            <LockKeyhole size={19} aria-hidden="true"/>
            <input id="auth-password" name="password" type={showPassword ? "text" : "password"} placeholder={isSignup ? "Create a strong password" : "Enter your password"} autoComplete={isSignup ? "new-password" : "current-password"} onChange={isSignup?e=>setPasswordSummary(passwordGuide(e.target.value)):undefined} minLength={isSignup ? 8 : undefined} required {...passwordField.props}/>
            <button type="button" className={s.toggle} onClick={()=>setShowPassword(value=>!value)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>{showPassword?<EyeOff size={20} aria-hidden="true"/>:<Eye size={20} aria-hidden="true"/>}</button>
          </div>
          {passwordField.feedback}{isSignup&&<PasswordGuide summary={passwordSummary} id="auth-password-help"/>}
        </div>
        {!isSignup && <div className={s.forgot}><Link href="/forgot-password">Forgot password?</Link></div>}
        <AuthFeedback error={error} notice={notice}/>
        <AuthSubmit loading={isSubmitting||googleLoading} label={isSignup ? "Create free account" : "Log in"} loadingLabel={isSignup ? "Creating account…" : "Logging in…"}/>
      </form>
      <p className={s.switch}>{isSignup ? "Already have an account?" : "New to Mock Buddy?"}{" "}<Link href={isSignup ? "/login" : "/signup"}>{isSignup ? "Log in" : "Create your free account"}</Link></p>
      <p className={s.legal}>By continuing, you agree to our <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy Policy</Link>.</p>
    </AuthShell>
  );
}
