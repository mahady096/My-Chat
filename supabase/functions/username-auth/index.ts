// Username + password authentication for MyChat.
// Required Edge Function secrets: SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, ALLOWED_ORIGINS.
// The service-role key is used only server-side. Never expose it to the browser.
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const MAX_SIGNUPS_PER_IP_PER_HOUR = 5;

function cors(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  const ok = ORIGINS.length === 0 || ORIGINS.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? (origin || "*") : "null",
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
  };
}
const reply = (req: Request, status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return reply(req, 405, { error: "Use POST." });

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SERVICE_ROLE_KEY");
  const anonKey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !serviceKey || !anonKey) return reply(req, 500, { error: "Server configuration is incomplete. Set SERVICE_ROLE_KEY and ensure the Supabase API key is available." });

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_) { return reply(req, 400, { error: "Invalid request." }); }
  const action = String(body.action ?? "");
  const username = String(body.username ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");

  if (!/^[a-z0-9_]{3,24}$/.test(username)) return reply(req, 400, { error: "ইউজারনেম ৩-২৪ অক্ষরের হতে হবে।" });
  if (password.length < 6 || password.length > 72) return reply(req, 400, { error: "পাসওয়ার্ড ৬-৭২ অক্ষরের হতে হবে।" });

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  if (action === "signup") {
    const displayName = String(body.display_name ?? "").trim().slice(0, 60) || username;
    const ip = (req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await admin.from("signup_attempts").select("id", { count: "exact", head: true }).eq("ip", ip).gte("created_at", since);
    if ((count ?? 0) >= MAX_SIGNUPS_PER_IP_PER_HOUR) return reply(req, 429, { error: "অনেকগুলো অ্যাকাউন্ট খোলার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" });
    await admin.from("signup_attempts").insert({ ip });
    await admin.from("signup_attempts").delete().lt("created_at", new Date(Date.now() - 86_400_000).toISOString());

    const { error } = await admin.auth.admin.createUser({
      email: `${username}@mychat.invalid`, password, email_confirm: true,
      user_metadata: { username, display_name: displayName, account_type: "temporary" },
    });
    if (error) {
      const taken = /already|registered|exists/i.test(error.message);
      return reply(req, taken ? 409 : 400, { error: taken ? "এই নামটি আগেই নেওয়া হয়েছে।" : "অ্যাকাউন্ট খোলা যায়নি।" });
    }
    return reply(req, 200, { success: true });
  }

  if (action === "login") {
    // Username is stored in profiles and remains unchanged when Auth email is upgraded.
    const { data: profile, error: profileError } = await admin
      .from("profiles").select("id").eq("username", username).maybeSingle();
    if (profileError || !profile?.id) return reply(req, 401, { error: "ইউজারনেম অথবা পাসওয়ার্ড ভুল।" });

    const { data: userData, error: userError } = await admin.auth.admin.getUserById(profile.id);
    const currentEmail = userData?.user?.email;
    if (userError || !currentEmail) return reply(req, 401, { error: "ইউজারনেম অথবা পাসওয়ার্ড ভুল।" });

    // Authenticate with the current Auth email but return the session to the app.
    const authClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: signedIn, error: signInError } = await authClient.auth.signInWithPassword({ email: currentEmail, password });
    if (signInError || !signedIn.session) return reply(req, 401, { error: "ইউজারনেম অথবা পাসওয়ার্ড ভুল।" });
    return reply(req, 200, { success: true, session: {
      access_token: signedIn.session.access_token,
      refresh_token: signedIn.session.refresh_token,
    } });
  }

  return reply(req, 400, { error: "Unknown action." });
});
