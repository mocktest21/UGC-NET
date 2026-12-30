import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_ORIGIN = Deno.env.get("MOCK_BUDDY_APP_ORIGIN") || "https://ugc-net-mock-test.vercel.app";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPTIONS = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store" };
function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return respond(405, { error: "Use POST" });
  const token = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return respond(401, { error: "Authentication required" });
  try {
    if (!URL || !ANON || !SERVICE) return respond(503, { error: "Server configuration unavailable" });
    const caller = createClient(URL, ANON, { ...OPTIONS, global: { headers: { Authorization: "Bearer " + token } } });
    const { data: { user }, error: authError } = await caller.auth.getUser(token);
    if (authError || !user) return respond(401, { error: "Invalid session" });
    if (user.app_metadata?.role !== "admin") return respond(403, { error: "Administrator access required" });
    // This invokes the Data API active-session guard and fresh database admin check.
    const guard = await caller.rpc("admin_student_directory", { p_search: "account-control-guard-" + crypto.randomUUID(), p_size: 1 });
    if (guard.error) return respond(403, { error: "Administrator session unavailable" });
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return respond(400, { error: "Invalid request" });
    const { student_id, action, reason } = body;
    if (typeof student_id !== "string" || !UUID.test(student_id) || !["suspend", "reactivate", "reset_password"].includes(action) || (reason !== undefined && (typeof reason !== "string" || reason.length > 500)) || (action === "suspend" && !reason?.trim())) {
      return respond(400, { error: "Invalid student, action or suspension reason" });
    }
    const service = createClient(URL, SERVICE, OPTIONS);
    const requestId = crypto.randomUUID();
    const begin = await service.rpc("admin_student_account_begin", { p_actor: user.id, p_student: student_id, p_action: action, p_request: requestId, p_reason: reason?.trim() || null });
    if (begin.error) {
      const status = begin.error.code === "42501" ? 403 : begin.error.code === "P0002" ? 404 : begin.error.code === "55P03" ? 429 : begin.error.code === "22023" ? 400 : 500;
      return respond(status, { error: status === 500 ? "Unable to start account operation" : begin.error.message });
    }
    let success = false;
    try {
      // Re-check the target immediately before performing the Auth operation.
      const target = await service.auth.admin.getUserById(student_id);
      if (target.error || !target.data.user || (target.data.user.app_metadata?.role || "student") !== "student") throw new Error("Target unavailable");
      if (action === "reset_password") {
        if (!target.data.user.email || target.data.user.email !== begin.data.email || begin.data.suspended) throw new Error("Recovery unavailable");
        const recovery = createClient(URL, ANON, { auth: { ...OPTIONS.auth, flowType: "implicit" } });
        const reset = await recovery.auth.resetPasswordForEmail(target.data.user.email, { redirectTo: new globalThis.URL("/reset-password", APP_ORIGIN).toString() });
        if (reset.error) throw reset.error;
      } else {
        const result = await service.auth.admin.updateUserById(student_id, { ban_duration: action === "suspend" ? "876000h" : "none" });
        if (result.error) throw result.error;
      }
      success = true;
    } catch {
      // No passwords, reset links, emails or tokens are exposed in logs or responses.
    }
    const finish = await service.rpc("admin_student_account_finish", { p_actor: user.id, p_student: student_id, p_request: requestId, p_success: success });
    if (finish.error) return respond(502, { error: "Audit completion unavailable; inspect account status before retrying", action_applied: success, request_id: requestId });
    if (!success) return respond(502, { error: "Account action failed", request_id: requestId });
    return respond(200, { ok: true, action, request_id: requestId, ...(action === "reset_password" ? { recovery_requested: true } : { status: action === "suspend" ? "suspended" : "active" }) });
  } catch {
    return respond(500, { error: "Unable to complete account operation" });
  }
});
