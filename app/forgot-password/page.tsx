"use client";
import {useSmartField} from "@/components/ui/SmartFormFeedback";

import { FormEvent, useRef, useState } from "react";
import { Mail } from "lucide-react";
import { AuthShell, AuthFeedback, AuthSubmit } from "@/components/auth/AuthShell";
import s from "@/components/auth/auth-redesign.module.css";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const submitLock=useRef(false);
  const field=useSmartField({requiredMessage:"Enter your email address.",invalidMessage:"Enter a valid email address.",validMessage:"Email format looks good"});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(submitLock.current)return;
    submitLock.current=true;
    setMessage("");
    setError("");
    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (resetError) throw resetError;
      setMessage("If an account exists for this email, a password reset link has been sent. Please check your inbox.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to send the reset email. Please try again.");
    } finally {
      submitLock.current=false;setLoading(false);
    }
  }

  return (
    <AuthShell mode="recovery" title="Reset your password" intro="Enter your registered email address to request a password reset link.">
      <form className={s.form} onSubmit={handleSubmit} aria-busy={loading}>
        <div className={s.field}>
          <label className={s.label} htmlFor="recovery-email">Email address</label>
          <div className={s.inputGroup}><Mail size={19} aria-hidden="true"/><input id="recovery-email" name="email" type="email" value={email} onChange={event=>setEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" required {...field.props}/></div>{field.feedback}
        </div>
        <AuthFeedback error={error} notice={message}/>
        <AuthSubmit loading={loading} label={message ? "Send another reset link" : "Send reset link"} loadingLabel="Sending…"/>
      </form>
    </AuthShell>
  );
}
