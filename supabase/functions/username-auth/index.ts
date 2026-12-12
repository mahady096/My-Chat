// Creates a name+password account (signup only). Logging in happens straight from the browser,
// so Supabase rate-limits every person by their own IP instead of this function's IP.
// Secrets: SERVICE_ROLE_KEY (required), ALLOWED_ORIGINS (comma separated site addresses; strongly recommended).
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
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SERVICE_ROLE_KEY");
  if (!url || !key) return reply(req, 500, { error: "Server configuration is incomplete." });

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_) { return reply(req, 400, { error: "Invalid request." }); }
  const username = String(body.username ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const displayName = String(body.display_name ?? "").trim().slice(0, 60) || username;
  if (body.action !== "signup") return reply(req, 400, { error: "Unknown action." });
  if (!/^[a-z0-9_]{3,24}$/.test(username)) return reply(req, 400, { error: "Invalid username." });
  if (password.length < 6 || password.length > 72) return reply(req, 400, { error: "Password must be 6-72 characters." });

  const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  // Simple per-IP limit so nobody can mass-create accounts.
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
});
