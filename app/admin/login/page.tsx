"use client";
import {useSmartField,FormSpinner} from "@/components/ui/SmartFormFeedback";
import BrandLogo from "@/components/brand/BrandLogo";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";


import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const submitLock=useRef(false);
  const field=useSmartField({requiredMessage:"Enter your email address.",invalidMessage:"Enter a valid email address.",validMessage:"Email format looks good"});
  const passwordField=useSmartField({requiredMessage:"Enter your password.",quietValid:true});
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error } = await supabase.auth.getUser();
        if (!active) return;
        if (!error && data.user?.app_metadata?.role === "admin") {
          const result = await supabase.rpc("is_mockmaster_admin");
          if (!active) return;
          if (!result.error && result.data === true) {
            router.replace("/admin");
            return;
          }
        }
      } catch {
        // Fail closed; the sign-in form remains available for a fresh login.
      }
      if (active) setChecking(false);
    })();
    return () => { active = false; };
  }, [router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(submitLock.current)return;
    submitLock.current=true;
    setError("");
    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (signInError) throw signInError;
      const allowed = data.user?.app_metadata?.role === "admin" ? await supabase.rpc("is_mockmaster_admin") : null;
      if (!allowed || allowed.error || allowed.data !== true) {
        await supabase.auth.signOut();
        throw new Error("This account does not have administrator access. Use an authorised admin account.");
      }
      window.location.assign("/admin");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to sign in. Please try again.");
      submitLock.current=false;setLoading(false);
    }
  }

  if (checking) return <MockMasterLoading variant="admin" title="Checking administrator session…"/>;

  return (
    <main className="auth-page admin-login-page">
      <section className="auth-shell">
        <div className="auth-aside">
          <a className="brand auth-brand" href="/"><BrandLogo tone="dark" size="wide"/></a>
          <div className="auth-aside-copy">
            <span className="auth-kicker">RESTRICTED ACCESS</span>
            <h1>Administrator<br /><span>control centre.</span></h1>
            <p>Sign in with your authorised administrator account to manage questions, imports and platform operations.</p>
            <div className="auth-benefits">
              <div><span>✓</span> Protected admin workspace</div>
              <div><span>✓</span> Question bank and review controls</div>
              <div><span>✓</span> Separate from student sign-in</div>
            </div>
          </div>
          <p className="auth-aside-foot">Mock Buddy Administration · A Buddy for Every Attempt.</p>
        </div>
        <div className="auth-form-side">
          <div className="auth-form-wrap">
            <a href="/" className="mb-admin-mobile-brand"><BrandLogo size="wide"/></a>
            <a className="auth-back" href="/">← Back to homepage</a>
            <span className="auth-kicker">ADMINISTRATOR SIGN IN</span>
            <h2>Admin login</h2>
            <p className="auth-intro">This login is only for authorised Mock Buddy administrators. Student accounts cannot enter the admin workspace.</p>
            <form className="auth-form" onSubmit={handleSubmit} aria-busy={loading}>
              <label className="auth-field">
                <span>Admin email address</span>
                <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="admin@example.com" autoComplete="username" required {...field.props} />{field.feedback}
              </label>
              <label className="auth-field">
                <span>Password</span>
                <div className="password-input">
                  <input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter admin password" autoComplete="current-password" required {...passwordField.props} />
                  <button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)}>{showPassword ? "Hide" : "Show"}</button>
                </div>{passwordField.feedback}
              </label>
              {error && <div className="auth-notice" role="alert">{error}</div>}
              <button className="btn btn-primary auth-submit" type="submit" disabled={loading}>
                {loading&&<FormSpinner/>}{loading ? "Verifying access…" : "Sign in to admin"} <span>→</span>
              </button>
            </form>
            <p className="auth-switch"><a href="/login">Student login</a></p>
            <p className="auth-legal">Access is granted only to accounts with the administrator role.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
