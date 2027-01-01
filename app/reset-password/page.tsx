"use client";
import {useSmartField,passwordGuide,PasswordGuide} from "@/components/ui/SmartFormFeedback";

import { FormEvent, useRef, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import { AuthShell, AuthFeedback, AuthSubmit } from "@/components/auth/AuthShell";
import s from "@/components/auth/auth-redesign.module.css";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const submitLock=useRef(false);
  const field=useSmartField({requiredMessage:"Enter your new password.",invalidMessage:"Use at least 8 characters.",quietValid:true,describedBy:"reset-password-help"});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(submitLock.current)return;
    submitLock.current=true;
    setMessage("");
    setError("");
    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setMessage("Your password has been updated. You can now log in with your new password.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The reset link may have expired. Request a new one and try again.");
    } finally {
      submitLock.current=false;setLoading(false);
    }
  }

  return (
    <AuthShell mode="recovery" title="Choose a new password" intro="Enter a new password for your Mock Buddy account.">
      <form className={s.form} onSubmit={handleSubmit} aria-busy={loading}>
        {!message && <div className={s.field}>
          <label className={s.label} htmlFor="reset-password">New password</label>
          <div className={s.inputGroup}><LockKeyhole size={19} aria-hidden="true"/><input id="reset-password" name="password" type={showPassword ? "text" : "password"} value={password} onChange={event=>setPassword(event.target.value)} minLength={8} autoComplete="new-password" placeholder="At least 8 characters" required {...field.props}/><button type="button" className={s.toggle} onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?"Hide password":"Show password"} aria-pressed={showPassword}>{showPassword?<EyeOff size={20} aria-hidden="true"/>:<Eye size={20} aria-hidden="true"/>}</button></div>
          {field.feedback}<PasswordGuide summary={passwordGuide(password)} id="reset-password-help"/>
        </div>}
        <AuthFeedback error={error} notice={message}/>
        {message ? <Link className={s.submit} href="/login">Go to login</Link> : <AuthSubmit loading={loading} label="Update password" loadingLabel="Updating…"/>}
        {error && !message && <Link className={s.secondary} href="/forgot-password">Request a new reset link</Link>}
      </form>
    </AuthShell>
  );
}
