"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, LockKeyhole, Mail, UserRound } from "lucide-react";
import { AuthShell, AuthFeedback, AuthSubmit } from "./AuthShell";
import s from "./auth-redesign.module.css";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type AuthFormProps = { mode: "login" | "signup" };

export default function AuthForm({ mode }: AuthFormProps) {
  const isSignup = mode === "signup";
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
        const mobile = String(formData.get("mobile") ?? "").trim();
        const { data, error: authError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/dashboard`,
            data: {
              full_name: fullName,
              phone_number: mobile ? `+91${mobile}` : null,
            },
          },
        });

        if (authError) throw authError;

        if (!data.session) {
          setNotice("Your account has been created. Check your email for a confirmation link, then return here to log in.");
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
      setError(caught instanceof Error ? caught.message : "Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthShell mode={mode}
      title={isSignup ? "Create your account" : "Welcome back!"}
      intro={isSignup ? "Start preparing for free. Choose your exam after creating your account." : "Pick up where you left off. Log in to continue your preparation."}>
      <form className={s.form} onSubmit={handleSubmit} aria-busy={isSubmitting}>
        {isSignup && <div className={s.field}>
          <label className={s.label} htmlFor="auth-name">Full name</label>
          <div className={s.inputGroup}><UserRound size={19} aria-hidden="true"/><input id="auth-name" name="fullName" type="text" placeholder="Enter your full name" autoComplete="name" required minLength={2}/></div>
        </div>}
        <div className={s.field}>
          <label className={s.label} htmlFor="auth-email">Email address</label>
          <div className={s.inputGroup}><Mail size={19} aria-hidden="true"/><input id="auth-email" name="email" type="email" placeholder="you@example.com" autoComplete="email" required/></div>
        </div>
        {isSignup && <div className={s.field}>
          <label className={s.label} htmlFor="auth-mobile">Mobile number <span className={s.optional}>(Optional)</span></label>
          <div className={s.inputGroup}><span className={s.country}>+91</span><input id="auth-mobile" name="mobile" type="tel" inputMode="numeric" placeholder="10-digit mobile number" autoComplete="tel-national" pattern="[6-9][0-9]{9}" maxLength={10}/></div>
        </div>}
        <div className={s.field}>
          <label className={s.label} htmlFor="auth-password">Password</label>
          <div className={s.inputGroup}>
            <LockKeyhole size={19} aria-hidden="true"/>
            <input id="auth-password" name="password" type={showPassword ? "text" : "password"} placeholder={isSignup ? "Create a strong password" : "Enter your password"} autoComplete={isSignup ? "new-password" : "current-password"} minLength={isSignup ? 8 : undefined} aria-describedby={isSignup ? "auth-password-help" : undefined} required/>
            <button type="button" className={s.toggle} onClick={()=>setShowPassword(value=>!value)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>{showPassword?<EyeOff size={20} aria-hidden="true"/>:<Eye size={20} aria-hidden="true"/>}</button>
          </div>
          {isSignup && <p id="auth-password-help" className={s.help}>Use at least 8 characters.</p>}
        </div>
        {!isSignup && <div className={s.forgot}><Link href="/forgot-password">Forgot password?</Link></div>}
        <AuthFeedback error={error} notice={notice}/>
        <AuthSubmit loading={isSubmitting} label={isSignup ? "Create free account" : "Log in"} loadingLabel={isSignup ? "Creating account…" : "Logging in…"}/>
      </form>
      <p className={s.switch}>{isSignup ? "Already have an account?" : "New to Mock Buddy?"}{" "}<Link href={isSignup ? "/login" : "/signup"}>{isSignup ? "Log in" : "Create your free account"}</Link></p>
      <p className={s.legal}>By continuing, you agree to our <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy Policy</Link>.</p>
    </AuthShell>
  );
}
