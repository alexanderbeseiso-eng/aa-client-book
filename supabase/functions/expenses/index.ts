// Expenses helper for the A&A Client Book.
//  - Pulls daily ad spend from Meta, TikTok and Google Ads into public.expenses ("Ad spend", one row per platform per day).
//  - Fridays: emails both partners a reminder to log the week's expenses.
//
// Secrets (Supabase -> Edge Functions -> Secrets). Each platform turns on once its secrets exist:
//   Meta:    META_ACCESS_TOKEN, META_AD_ACCOUNT_ID            (optional META_API_VERSION, default v24.0)
//   TikTok:  TIKTOK_ACCESS_TOKEN, TIKTOK_ADVERTISER_ID
//   Google:  GOOGLE_ADS_DEVELOPER_TOKEN, GOOGLE_ADS_CUSTOMER_ID (optional GOOGLE_ADS_LOGIN_CUSTOMER_ID, GOOGLE_ADS_API_VERSION default v22)
//            + someone taps "Connect Google Ads" in the app (reuses GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)
//   Email:   GMAIL_USER, GMAIL_APP_PASSWORD (already used by the morning email)
//
// Calls: {action:"status"} · {action:"sync", days?} (signed-in member) · cron with x-cron-secret (daily)
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.14";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const env = (k: string) => (Deno.env.get(k) || "").trim();
const TZ = "America/Los_Angeles";
const APP = "https://alexanderbeseiso-eng.github.io/aa-client-book/#expenses";
type Day = { date: string; amount: number };
type Admin = SupabaseClient;

const ymd = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ }); // YYYY-MM-DD in LA
function range(days: number) { const until = new Date(); const since = new Date(Date.now() - (days - 1) * 864e5); return { since: ymd(since), until: ymd(until) }; }

// ---------- providers ----------
async function meta(days: number): Promise<Day[]> {
  const token = env("META_ACCESS_TOKEN"), acct = env("META_AD_ACCOUNT_ID").replace(/^act_/, ""), v = env("META_API_VERSION") || "v24.0";
  const { since, until } = range(days);
  const out: Day[] = [];
  let url: string | null = `https://graph.facebook.com/${v}/act_${acct}/insights?` + new URLSearchParams({
    fields: "spend", level: "account", time_increment: "1", time_range: JSON.stringify({ since, until }), limit: "100", access_token: token,
  });
  for (let i = 0; url && i < 10; i++) {
    const r: Response = await fetch(url); const j: any = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error?.message || `Meta error ${r.status}`);
    for (const row of j.data || []) out.push({ date: row.date_start, amount: Number(row.spend) || 0 });
    url = j.paging?.next || null;
  }
  return out;
}
async function tiktok(days: number): Promise<Day[]> {
  const { since, until } = range(days);
  const q = new URLSearchParams({
    advertiser_id: env("TIKTOK_ADVERTISER_ID"), report_type: "BASIC", data_level: "AUCTION_ADVERTISER",
    dimensions: JSON.stringify(["stat_time_day"]), metrics: JSON.stringify(["spend"]), start_date: since, end_date: until, page_size: "1000",
  });
  const r = await fetch(`https://business-api.tiktok.com/open_api/v1.3/report/integrated/get/?${q}`, { headers: { "Access-Token": env("TIKTOK_ACCESS_TOKEN") } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.code !== 0) throw new Error(j.message || `TikTok error ${r.status}`);
  return (j.data?.list || []).map((x: any) => ({ date: String(x.dimensions?.stat_time_day || "").slice(0, 10), amount: Number(x.metrics?.spend) || 0 }));
}
async function google(admin: Admin, days: number): Promise<Day[]> {
  const { data: acct } = await admin.from("google_accounts").select("refresh_token").eq("ads", true).order("connected_at", { ascending: false }).limit(1).maybeSingle();
  if (!acct) throw new Error("Tap Connect Google Ads in the app");
  const tr = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), refresh_token: acct.refresh_token, grant_type: "refresh_token" }),
  });
  const tj = await tr.json().catch(() => ({}));
  if (!tj.access_token) throw new Error("Google sign-in expired. Reconnect Google Ads.");
  const cid = env("GOOGLE_ADS_CUSTOMER_ID").replace(/\D/g, ""), login = env("GOOGLE_ADS_LOGIN_CUSTOMER_ID").replace(/\D/g, ""), v = env("GOOGLE_ADS_API_VERSION") || "v22";
  const { since, until } = range(days);
  const r = await fetch(`https://googleads.googleapis.com/${v}/customers/${cid}/googleAds:searchStream`, {
    method: "POST",
    headers: { Authorization: `Bearer ${tj.access_token}`, "developer-token": env("GOOGLE_ADS_DEVELOPER_TOKEN"), "Content-Type": "application/json", ...(login ? { "login-customer-id": login } : {}) },
    body: JSON.stringify({ query: `SELECT segments.date, metrics.cost_micros FROM customer WHERE segments.date BETWEEN '${since}' AND '${until}'` }),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) { const e = Array.isArray(j) ? j[0]?.error : j?.error; throw new Error(e?.details?.[0]?.errors?.[0]?.message || e?.message || `Google Ads error ${r.status}`); }
  const out: Day[] = [];
  for (const batch of Array.isArray(j) ? j : [j]) for (const row of batch?.results || []) out.push({ date: row.segments?.date, amount: Number(row.metrics?.costMicros || 0) / 1e6 });
  return out;
}

const PROVIDERS = {
  meta: { label: "Meta ads", ready: () => !!(env("META_ACCESS_TOKEN") && env("META_AD_ACCOUNT_ID")) },
  tiktok: { label: "TikTok ads", ready: () => !!(env("TIKTOK_ACCESS_TOKEN") && env("TIKTOK_ADVERTISER_ID")) },
  google: { label: "Google ads", ready: () => !!(env("GOOGLE_ADS_DEVELOPER_TOKEN") && env("GOOGLE_ADS_CUSTOMER_ID")) },
} as const;
type Src = keyof typeof PROVIDERS;

async function getSetting(admin: Admin, key: string) { const { data } = await admin.from("app_settings").select("value").eq("key", key).maybeSingle(); return data?.value ?? null; }
async function setSetting(admin: Admin, key: string, value: unknown) { await admin.from("app_settings").upsert({ key, value: typeof value === "string" ? value : JSON.stringify(value), updated_at: new Date().toISOString() }); }
const parse = (v: unknown) => { if (v && typeof v === "object") return v as any; try { return JSON.parse(String(v || "{}")); } catch { return {}; } };

async function syncAds(admin: Admin, days: number) {
  const state = parse(await getSetting(admin, "ads_sync"));
  const paidBy = String((await getSetting(admin, "ads_paid_by")) || "Alexander").replace(/"/g, "") === "Arturo" ? "Arturo" : "Alexander";
  const result: Record<string, unknown> = {};
  for (const src of Object.keys(PROVIDERS) as Src[]) {
    if (!PROVIDERS[src].ready()) continue;
    try {
      const rows = src === "meta" ? await meta(days) : src === "tiktok" ? await tiktok(days) : await google(admin, days);
      const keys = rows.map((d) => `${src}:${d.date}`);
      const { data: have } = await admin.from("expenses").select("id,external_key,amount").in("external_key", keys.length ? keys : ["-"]);
      const byKey = new Map((have || []).map((h: any) => [h.external_key, h]));
      let added = 0, updated = 0;
      for (const d of rows) {
        if (!d.date) continue;
        const amt = Math.round(d.amount * 100) / 100, key = `${src}:${d.date}`, ex: any = byKey.get(key);
        if (ex) { if (Number(ex.amount) !== amt) { await admin.from("expenses").update({ amount: amt }).eq("id", ex.id); updated++; } }
        else if (amt > 0) {
          await admin.from("expenses").insert({ spent_on: d.date, amount: amt, category: "Ad spend", paid_by: paidBy, split: true, note: PROVIDERS[src].label, source: src, external_key: key, created_by: "ad sync" });
          added++;
        }
      }
      state[src] = { last: new Date().toISOString(), error: null };
      result[src] = { added, updated };
    } catch (e) {
      state[src] = { ...(state[src] || {}), error: String((e as Error)?.message || e).slice(0, 300) };
      result[src] = { error: state[src].error };
    }
  }
  await setSetting(admin, "ads_sync", state);
  return result;
}

// ---------- Friday reminder ----------
const money = (n: number) => "$" + (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
async function fridayEmail(admin: Admin, force = false, onlyTo?: string) {
  const todayLA = ymd(new Date());
  const weekday = new Date().toLocaleDateString("en-US", { weekday: "long", timeZone: TZ });
  if (!force) {
    if (weekday !== "Friday") return { skipped: "not_friday" };
    if ((await getSetting(admin, "expense_reminder_last")) === todayLA) return { skipped: "already_sent" };
  }
  const user = env("GMAIL_USER"), pass = env("GMAIL_APP_PASSWORD").replace(/\s+/g, "");
  if (!user || !pass) return { error: "gmail_not_configured" };
  // Monday of this week (LA)
  const d = new Date(todayLA + "T12:00:00Z"); const dow = (d.getUTCDay() + 6) % 7; const mon = new Date(d.getTime() - dow * 864e5).toISOString().slice(0, 10);
  const { data: all } = await admin.from("expenses").select("spent_on,amount,category,paid_by,split");
  const week = (all || []).filter((x: any) => x.spent_on >= mon && x.spent_on <= todayLA && x.category !== "Settle-up");
  const total = week.reduce((a: number, x: any) => a + Number(x.amount), 0);
  const byCat = new Map<string, number>(); week.forEach((x: any) => byCat.set(x.category, (byCat.get(x.category) || 0) + Number(x.amount)));
  let bal = 0; for (const x of all || []) { const s = x.paid_by === "Alexander" ? 1 : -1; if (x.category === "Settle-up") bal += s * Number(x.amount); else if (x.split) bal += s * Number(x.amount) / 2; }
  const tally = Math.abs(bal) < 0.01 ? "You're all square on shared expenses." : bal > 0 ? `Arturo owes Alexander ${money(bal)} on shared expenses.` : `Alexander owes Arturo ${money(-bal)} on shared expenses.`;
  const lines = [...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => `<tr><td style="padding:7px 0;border-bottom:1px solid #E6E2D8;font:15px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:#111614">${esc(c)}</td><td align="right" style="padding:7px 0;border-bottom:1px solid #E6E2D8;font:600 15px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:#111614">${money(v)}</td></tr>`).join("");
  const html = `<!doctype html><html><head><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"></head><body style="margin:0;padding:0;background:#F4F3EF"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F3EF"><tr><td align="center" style="padding:20px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:14px"><tr><td style="padding:22px 22px 18px;background:#0F3A2C;border-radius:14px 14px 0 0;font:600 20px/1.25 -apple-system,Segoe UI,Arial,sans-serif;color:#F3EEDF">Log this week's expenses<div style="font:14px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#CFE0D7;padding-top:4px">Labels, shipping, authentication, boxes, meals, gas: anything you paid for since Monday.</div></td></tr><tr><td style="padding:16px 22px 22px"><p style="margin:0 0 8px;font:15px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#111614">Logged so far this week: <b>${money(total)}</b>${week.length ? ` across ${week.length} expense${week.length === 1 ? "" : "s"}` : ""}.</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lines}</table><p style="margin:14px 0 0;font:15px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#111614">${esc(tally)}</p><table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:20px"><tr><td style="background:#0F3A2C;border-radius:10px"><a href="${APP}" style="display:inline-block;padding:12px 20px;font:600 15px -apple-system,Segoe UI,Arial,sans-serif;color:#FFFFFF;text-decoration:none">Add expenses</a></td></tr></table></td></tr></table></td></tr></table></body></html>`;
  const text = `Log this week's expenses.\nLogged so far this week: ${money(total)}.\n${[...byCat.entries()].map(([c, v]) => `- ${c}: ${money(v)}`).join("\n")}\n${tally}\n\nAdd expenses: ${APP}`;
  const { data: mem } = await admin.from("members").select("email");
  const to = onlyTo || (mem || []).map((m: any) => m.email).join(", ");
  const tr = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
  try { await tr.sendMail({ from: `"A&A Client Book" <${user}>`, to, subject: `Friday: log this week's expenses (${money(total)} so far)`, html, text }); }
  catch (e) { return { error: "send_failed", detail: String((e as Error)?.message || e) }; }
  if (!force) await setSetting(admin, "expense_reminder_last", todayLA);
  return { sent: true, to };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let body: any = {}; try { body = await req.json(); } catch { body = {}; }

  const ck = req.headers.get("x-cron-secret");
  if (ck) {
    const cs = await getSetting(admin, "cron_secret");
    if (!cs || cs !== ck) return json({ error: "bad_secret" }, 401);
    const ads = await syncAds(admin, 7);
    const reminder = await fridayEmail(admin);
    return json({ ok: true, ads, reminder });
  }

  const jwt = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  const { data: u } = await admin.auth.getUser(jwt);
  const member = u?.user?.email?.toLowerCase();
  if (!member) return json({ error: "not_signed_in" }, 401);
  const { data: m } = await admin.from("members").select("email").ilike("email", member).maybeSingle();
  if (!m) return json({ error: "not_a_member" }, 403);

  if (body.action === "status") {
    const state = parse(await getSetting(admin, "ads_sync"));
    const { data: g } = await admin.from("google_accounts").select("member_email").eq("ads", true).limit(1);
    const out: Record<string, unknown> = {};
    for (const src of Object.keys(PROVIDERS) as Src[]) out[src] = { ready: PROVIDERS[src].ready(), last: state[src]?.last || null, error: state[src]?.error || null };
    (out.google as any).connected = !!(g && g.length);
    (out.google as any).oauth = !!(env("GOOGLE_CLIENT_ID") && env("GOOGLE_CLIENT_SECRET"));
    return json(out);
  }
  if (body.action === "sync") return json(await syncAds(admin, Math.min(Math.max(Number(body.days) || 30, 1), 90)));
  if (body.action === "test_reminder") return json(await fridayEmail(admin, true, member));
  return json({ error: "unknown_action" }, 400);
});
