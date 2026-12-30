import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import webpush from "npm:web-push@3.6.7";

const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const vapidPublic = Deno.env.get("MOCK_BUDDY_VAPID_PUBLIC_KEY") || "";
const vapidPrivate = Deno.env.get("MOCK_BUDDY_VAPID_PRIVATE_KEY") || "";
const vapidSubject = Deno.env.get("MOCK_BUDDY_VAPID_SUBJECT") || "https://ugc-net-mock-test.vercel.app";
const endpointPattern = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)?push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\/[A-Za-z0-9_./?=&%+~-]+$/;
const reply = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), {status, headers: {"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405,{error:"POST required"});
  if (!serviceKey || req.headers.get("Authorization") !== "Bearer " + serviceKey) return reply(403,{error:"Worker authorization required"});
  if (!projectUrl || !vapidPublic || !vapidPrivate || !vapidSubject) return reply(503,{error:"Web Push configuration unavailable"});
  const db = createClient(projectUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  try {
    // Small batch to keep execution time and free-tier usage bounded.
    const claim = await db.rpc("notification_push_claim",{p_limit:10});
    if (claim.error) return reply(500,{error:"Queue unavailable"});
    let sent=0, retried=0, failed=0, finishErrors=0;
    for (const job of claim.data || []) {
      let status: "sent" | "retry" | "failed" | "gone" = "retry";
      try {
        if (typeof job.endpoint !== "string" || !endpointPattern.test(job.endpoint)) {
          status="failed";
        } else {
          // Do not send private details or external links on a lock screen.
          const data = JSON.stringify({title:"Mock Buddy",body:"You have a new update. Open Mock Buddy to view it.",url:"/dashboard",tag:job.message_id});
          const request = webpush.generateRequestDetails({endpoint:job.endpoint,keys:{p256dh:job.p256dh,auth:job.auth}},data,{
            TTL:Math.max(0,Math.min(3600,Number(job.ttl)||0)),
            urgency:"normal",
            contentEncoding:"aes128gcm",
            vapidDetails:{subject:vapidSubject,publicKey:vapidPublic,privateKey:vapidPrivate}
          });
          const response = await fetch(request.endpoint,{method:"POST",headers:request.headers,body:request.body ? new Uint8Array(request.body) : undefined,redirect:"error",signal:AbortSignal.timeout(5000)});
          if (response.ok) status="sent";
          else if (response.status===404 || response.status===410) status="gone";
          else if (response.status===429 || response.status>=500) status="retry";
          else status="failed";
          await response.body?.cancel().catch(()=>{});
        }
      } catch {
        status="retry";
      }
      const done=await db.rpc("notification_push_finish",{p_id:job.id,p_attempt:job.attempt,p_status:status});
      if (done.error || !done.data) finishErrors++;
      if(status==="sent") sent++; else if(status==="retry") retried++; else failed++;
    }
    return reply(finishErrors?502:200,{sent,retried,failed,finishErrors});
  } catch {
    return reply(500,{error:"Push worker failed"});
  }
});
