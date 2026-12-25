import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (code && !url.searchParams.has("error")) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error && data.user) {
        return NextResponse.redirect(new URL(data.user.user_metadata?.onboarding_completed === true ? "/dashboard" : "/onboarding", url.origin));
      }
    } catch { /* Return a generic error; do not expose tokens or configuration. */ }
  }
  return NextResponse.redirect(new URL("/login?auth_error=callback", url.origin));
}
