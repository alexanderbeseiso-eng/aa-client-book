// Web push notifications for the A&A Client Book (installed home-screen app).
// - GET / {action:"vapid"}: public VAPID key (keys are generated once and kept in public.push_keys, which has RLS with no policies).
// - {action:"test"} from a signed-in member: sends a test to that member's devices.
// - {action:"lead", id} from the clients insert trigger (x-cron-secret): "New sourcing/sell request".
// - {action:"scheduled"} from hourly pg_cron (x-cron-secret): follow-ups that just came due, and stock that hasn't moved in 7 days.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const APP = "https://alexanderbeseiso-eng.github.io/aa-client-book/";
const HR = 36e5, DY = 864e5;
const dval = (s: unknown) => { if (!s) return null; const t = String(s); const x = Date.parse(t.length === 10 ? t + "T12:00:00" : t); return isNaN(x) ? null : x; };
const nm = (c: any) => `${c.first_name || ""} ${c.last_name || ""}`.trim() || c.email || "Unnamed";
const first = (c: any) => (c.first_name || nm(c)).split(" ")[0];

type Admin = ReturnType<typeof createClient>;

async function keys(admin: Admin) {
  const { data } = await admin.from("push_keys").select("public_key,private_key").eq("id", 1).maybeSingle();
  if (data) return data as { public_key: string; private_key: string };
  const k = webpush.generateVAPIDKeys();
  await admin.from("push_keys").upsert({ id: 1, public_key: k.publicKey, private_key: k.privateKey });
  const { data: again } = await admin.from("push_keys").select("public_key,private_key").eq("id", 1).single();
  return again as { public_key: string; private_key: string };
}

async function send(admin: Admin, msg: { title: string; body: string; url?: string; tag?: string }, onlyEmail?: string) {
  const k = await keys(admin);
  webpush.setVapidDetails("mailto:contact@aatimetrading.com", k.public_key, k.private_key);
  let q = admin.from("push_subscriptions").select("id,endpoint,p256dh,auth,email");
  if (onlyEmail) q = q.ilike("email", onlyEmail);
  const { data: subs } = await q;
  let ok = 0, gone = 0;
  const payload = JSON.stringify({ title: msg.title, body: msg.body, url: msg.url || APP, tag: msg.tag || "" });
  await Promise.all((subs || []).map(async (s: any) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: "high" });
      ok++; await admin.from("push_subscriptions").update({ last_ok: new Date().toISOString() }).eq("id", s.id);
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) { gone++; await admin.from("push_subscriptions").delete().eq("id", s.id); }
      else console.error("push failed", e?.statusCode, e?.body || String(e));
    }
  }));
  return { devices: (subs || []).length, sent: ok, removed: gone };
}

// Claims a notification key once; returns false if it was already sent.
async function once(admin: Admin, key: string) {
  const { error } = await admin.from("push_log").insert({ key });
  return !error;
}

// Same follow-up timing per stage as the app (app.js followAt).
function followAt(c: any, tl: any[]) {
  const touches = (all: boolean) => [dval(c.last_emailed), dval(c.last_reply), ...tl.filter((x) => all || x.kind !== "Stage").map((x) => dval(x.happened_on))].filter(Boolean) as number[];
  const m = String(c.notes || "").match(/Submitted ([A-Z][a-z]{2} \d{1,2}, \d{4})/);
  const all = touches(true); if (m) { const v = dval(m[1]); if (v) all.push(v); }
  const lt = all.length ? Math.max(...all) : (dval(c.created_at) || 0);
  const real = touches(false);
  const st = tl.filter((x) => x.kind === "Stage" && x.body === "Moved to " + c.status).map((x) => dval(x.happened_on) || dval(x.created_at)).filter(Boolean) as number[];
  const since = st.length ? Math.max(...st) : null;
  switch (c.status) {
    case "New Lead": return real.length ? Math.max(...real) + DY : (dval(c.created_at) || lt) + 2 * HR;
    case "Awaiting Response": return lt + 3 * DY;
    case "In Conversation": return lt + 2 * DY;
    case "Quoted": return lt + DY;
    case "Sourcing": return lt + 2 * DY;
    case "Bought": { const b = dval(c.bought_on) || since || lt; return lt < b + 14 * DY ? b + 14 * DY : lt + 90 * DY; }
    case "No Response": { const s = since || lt, k = real.filter((t) => t >= s).length; return k === 0 ? s + 7 * DY : lt + (k === 1 ? 14 : 30) * DY; }
    case "Backed Out": return lt + 30 * DY;
  }
  return lt + 7 * DY;
}

async function scheduled(admin: Admin) {
  const now = Date.now(), out: any = {};
  const ptHour = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/Los_Angeles" }));
  // Quiet hours: only between 8am and 8pm Pacific.
  if (ptHour < 8 || ptHour >= 20) return { quiet: true, ptHour };

  // Follow-ups that have come due and haven't been announced for this due time.
  const [{ data: cl }, { data: tl }] = await Promise.all([admin.from("clients").select("*"), admin.from("timeline").select("client_id,kind,body,happened_on,created_at")]);
  const by = new Map<string, any[]>(); (tl || []).forEach((x: any) => { if (!by.has(x.client_id)) by.set(x.client_id, []); by.get(x.client_id)!.push(x); });
  const due: any[] = [];
  for (const c of cl || []) {
    const at = followAt(c, by.get(c.id) || []);
    if (!at || now < at) continue;
    if (now - at > 45 * DY) continue; // ignore long-dead leads
    if (await once(admin, `follow:${c.id}:${Math.floor(at / HR)}`)) due.push(c);
  }
  if (due.length) {
    const names = due.slice(0, 4).map(first).join(", ") + (due.length > 4 ? ` +${due.length - 4} more` : "");
    out.follow = await send(admin, { title: due.length === 1 ? `Follow up with ${nm(due[0])}` : `${due.length} clients need a follow-up`, body: due.length === 1 ? `${due[0].status}${due[0].watch_name || due[0].watch_requested ? " · " + (due[0].watch_name || due[0].watch_requested) : ""}` : names, url: APP + "#clients", tag: "follow" });
  }

  // Stock on hand or on consignment with no status change in 7+ days (once a week per watch), checked at 9am.
  if (ptHour === 9) {
    const { data: st } = await admin.from("stock").select("id,kind,status,status_dates,brand_model,reference,created_at").in("kind", ["owned", "consigned"]).in("status", ["Intake", "Listed", "Pending"]);
    const stale: any[] = [];
    for (const s of st || []) {
      const ds = Object.values(s.status_dates || {}).map(dval).filter(Boolean) as number[];
      const last = Math.max(dval(s.created_at) || 0, ...(ds.length ? ds : [0]));
      const days = Math.floor((now - last) / DY);
      if (days >= 7 && await once(admin, `stock:${s.id}:${Math.floor(days / 7)}`)) stale.push({ ...s, days });
    }
    if (stale.length) {
      const w = (s: any) => [s.brand_model, s.reference].filter(Boolean).join(" ") || "A watch";
      out.stock = await send(admin, { title: stale.length === 1 ? `${w(stale[0])} hasn't moved in ${stale[0].days} days` : `${stale.length} watches haven't moved in a week`, body: stale.length === 1 ? `${stale[0].kind === "consigned" ? "Consignment" : "On hand"} · ${stale[0].status}` : stale.slice(0, 3).map(w).join(", ") + (stale.length > 3 ? ` +${stale.length - 3} more` : ""), url: APP + "#stock", tag: "stock" });
    }
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let b: any = {}; try { b = req.method === "POST" ? await req.json() : {}; } catch { /* empty */ }
  const action = b.action || new URL(req.url).searchParams.get("action") || "vapid";
  if (action === "vapid") return json({ publicKey: (await keys(admin)).public_key });

  const ck = req.headers.get("x-cron-secret");
  let cron = false;
  if (ck) { const { data } = await admin.from("app_settings").select("value").eq("key", "cron_secret").maybeSingle(); cron = !!data?.value && data.value === ck; }
  if (cron && action === "lead") {
    const { data: c } = await admin.from("clients").select("*").eq("id", b.id).maybeSingle();
    if (!c || !(await once(admin, `lead:${c.id}`))) return json({ skipped: true });
    const sell = /sell/i.test(c.source || "") || /^SELLING:/.test(c.watch_requested || "");
    const w = String(c.watch_requested || c.watch_name || "").replace(/^SELLING:\s*/, "");
    return json(await send(admin, { title: sell ? `New sell request: ${nm(c)}` : `New sourcing request: ${nm(c)}`, body: [w || "No watch named", c.budget].filter(Boolean).join(" · "), url: APP + "#clients", tag: "lead-" + c.id }));
  }
  if (cron && action === "scheduled") return json(await scheduled(admin));

  // Signed-in member actions
  const jwt = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  const { data: u } = await admin.auth.getUser(jwt);
  const em = u?.user?.email?.toLowerCase(); if (!em) return json({ error: "not_signed_in" }, 401);
  const { data: m } = await admin.from("members").select("email").ilike("email", em).maybeSingle(); if (!m) return json({ error: "not_a_member" }, 403);
  if (action === "test") return json(await send(admin, { title: "Notifications are on", body: "You'll get new requests, follow-ups and stock reminders here.", url: APP, tag: "test" }, em));
  return json({ error: "unknown_action" }, 400);
});
