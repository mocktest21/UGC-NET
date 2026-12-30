import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// For a recovery email template containing the TokenHash, this consumes
// the one-time recovery token and creates the cookie-backed session.
// Only the existing password reset screen is a permitted success target.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  let success = false;
  if (url.searchParams.get("type") === "recovery" && tokenHash && /^[A-Za-z0-9_-]{16,512}$/.test(tokenHash)) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
      success = !error && Boolean(data.session && data.user);
    } catch { /* Do not expose the recovery token or Auth details. */ }
  }
  const response = NextResponse.redirect(new URL(success ? "/reset-password" : "/forgot-password?error=recovery", url.origin));
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
