// Google Calendar sync for the Client Book.
// Each team member connects their own Google account; their appointments and the
// birthdays of clients they own go on that account's primary calendar.
//
// Secrets (Supabase -> Edge Functions -> Secrets):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET   from the Google Cloud OAuth client (Web application)
//   APP_URL (optional)                       where to send people back after connecting
//
// Calls (POST JSON with the member's Supabase JWT, unless noted):
//   {action:"start"}            -> {url}   Google consent page
//   GET ?code&state                         Google redirects here after consent
//   {action:"status"}           -> {connected, google_email, last_sync_at, last_error}
//   {action:"disconnect"}
//   {action:"push", id}                     create/update the Google event for one appointment
//   {action:"delete", id}                   delete appointment + its Google event
//   {action:"sync"}                         push pending, pull changes from Google, refresh birthdays
//   cron (x-cron-secret header)             sync for every connected member
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const TZ = "America/Los_Angeles";
const REDIRECT = Deno.env.get("GCAL_REDIRECT_URI") || "https://gyrhwzygfounnnixisij.supabase.co/functions/v1/gcal";
const APP_URL = Deno.env.get("APP_URL") || "https://alexanderbeseiso-eng.github.io/aa-client-book/";
const CID = Deno.env.get("GOOGLE_CLIENT_ID") || "", CSEC = Deno.env.get("GOOGLE_CLIENT_SECRET") || "";
const CAL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const KIND: Record<string, string> = { Call: "Call", Viewing: "Viewing", Delivery: "Delivery", "Follow-up": "Follow-up", Other: "Appointment" };

type Admin = SupabaseClient;
type Appt = Record<string, any>;

// ---------- Google auth ----------
const tokenCache = new Map<string, string>();
async function accessToken(admin: Admin, member: string): Promise<string | null> {
  if (tokenCache.has(member)) return tokenCache.get(member)!;
  const { data: acct } = await admin.from("google_accounts").select("refresh_token").eq("member_email", member).maybeSingle();
  if (!acct) return null;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CID, client_secret: CSEC, refresh_token: acct.refresh_token, grant_type: "refresh_token" }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) {
    await admin.from("google_accounts").update({ last_error: "Google sign-in expired. Reconnect Google Calendar." }).eq("member_email", member);
    return null;
  }
  tokenCache.set(member, j.access_token);
  return j.access_token;
}
async function g(token: string, url: string, method = "GET", body?: unknown) {
  const r = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data: any = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: r.ok, status: r.status, data };
}

// ---------- Appointments -> Google ----------
const clientName = (c: any) => c ? [c.first_name, c.last_name].filter(Boolean).join(" ").trim() : "";
function eventBody(a: Appt, c: any) {
  const who = clientName(c);
  const summary = a.title?.trim() || [KIND[a.kind] || "Appointment", who].filter(Boolean).join(" with ");
  const desc = [
    a.notes,
    c && [who && `Client: ${who}`, c.phone && `Phone: ${c.phone}`, c.email && `Email: ${c.email}`, c.watch_requested && `Watch: ${c.watch_requested}`].filter(Boolean).join("\n"),
    "Booked in the A&A Client Book",
  ].filter(Boolean).join("\n\n");
  const ev: any = {
    summary,
    description: desc,
    location: a.location || "",
    start: { dateTime: new Date(a.starts_at).toISOString(), timeZone: TZ },
    end: { dateTime: new Date(a.ends_at).toISOString(), timeZone: TZ },
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 1440 }, { method: "popup", minutes: 60 }, { method: "popup", minutes: 15 }] },
    extendedProperties: { private: { aa_app: "1", aa_appt_id: a.id } },
  };
  ev.attendees = a.invite_client && c?.email ? [{ email: c.email.trim(), displayName: who || undefined }] : [];
  return ev;
}

async function pushOne(admin: Admin, a: Appt): Promise<string> {
  const token = await accessToken(admin, a.owner_email);
  if (!token) { await admin.from("appointments").update({ sync_state: "local", sync_error: null }).eq("id", a.id); return "not_connected"; }
  const notify = a.invite_client ? "all" : "none";
  // Cancelled: take it off the calendar (tells the client if they were invited).
  if (a.status === "Cancelled") {
    if (a.google_event_id) {
      const r = await g(token, `${CAL}/${encodeURIComponent(a.google_event_id)}?sendUpdates=${notify}`, "DELETE");
      if (!r.ok && r.status !== 404 && r.status !== 410) return fail(admin, a, r);
    }
    await admin.from("appointments").update({ google_event_id: null, sync_state: "synced", sync_error: null }).eq("id", a.id);
    return "removed";
  }
  let c = null;
  if (a.client_id) ({ data: c } = await admin.from("clients").select("first_name,last_name,email,phone,watch_requested").eq("id", a.client_id).maybeSingle());
  const body = eventBody(a, c);
  let r;
  if (a.google_event_id) {
    r = await g(token, `${CAL}/${encodeURIComponent(a.google_event_id)}?sendUpdates=${notify}`, "PATCH", body);
    if (r.status === 404 || r.status === 410) r = null; // deleted on Google's side: recreate
  }
  if (!r) r = await g(token, `${CAL}?sendUpdates=${notify}`, "POST", body);
  if (!r.ok) return fail(admin, a, r);
  await admin.from("appointments").update({ google_event_id: r.data.id, sync_state: "synced", sync_error: null }).eq("id", a.id);
  return "synced";
}
async function fail(admin: Admin, a: Appt, r: { status: number; data: any }) {
  const msg = r.data?.error?.message || `Google error ${r.status}`;
  await admin.from("appointments").update({ sync_state: "error", sync_error: msg }).eq("id", a.id);
  return "error";
}
async function pushPending(admin: Admin, member: string) {
  const { data } = await admin.from("appointments").select("*").eq("owner_email", member).in("sync_state", ["pending", "error", "local"]).limit(100);
  let n = 0;
  for (const a of data ?? []) if ((await pushOne(admin, a)) === "synced") n++;
  return n;
}

// ---------- Google -> appointments (changes made in Google Calendar) ----------
async function pull(admin: Admin, member: string) {
  const token = await accessToken(admin, member);
  if (!token) return 0;
  const { data: acct } = await admin.from("google_accounts").select("last_sync_at").eq("member_email", member).maybeSingle();
  const started = new Date().toISOString();
  const qs = new URLSearchParams({ privateExtendedProperty: "aa_app=1", showDeleted: "true", maxResults: "250", singleEvents: "false" });
  if (acct?.last_sync_at) qs.set("updatedMin", new Date(new Date(acct.last_sync_at).getTime() - 5 * 60e3).toISOString());
  let page: string | undefined, changed = 0;
  for (let i = 0; i < 10; i++) {
    if (page) qs.set("pageToken", page);
    const r = await g(token, `${CAL}?${qs}`);
    if (!r.ok) { await admin.from("google_accounts").update({ last_error: r.data?.error?.message || `Google error ${r.status}` }).eq("member_email", member); return changed; }
    for (const ev of r.data.items ?? []) {
      const id = ev.extendedProperties?.private?.aa_appt_id;
      if (!id) continue;
      const { data: a } = await admin.from("appointments").select("*").eq("id", id).eq("owner_email", member).maybeSingle();
      if (!a) continue;
      if (ev.status === "cancelled") {
        if (a.status !== "Cancelled" && a.google_event_id === ev.id) {
          await admin.from("appointments").update({ status: "Cancelled", google_event_id: null, sync_state: "synced", sync_error: null }).eq("id", a.id);
          changed++;
        }
        continue;
      }
      // If the app changed it after Google did, the app wins (next push fixes Google).
      if (new Date(a.updated_at) > new Date(ev.updated) && a.sync_state !== "synced") continue;
      const start = ev.start?.dateTime, end = ev.end?.dateTime;
      const patch: Record<string, unknown> = {};
      if (start && new Date(start).getTime() !== new Date(a.starts_at).getTime()) patch.starts_at = new Date(start).toISOString();
      if (end && new Date(end).getTime() !== new Date(a.ends_at).getTime()) patch.ends_at = new Date(end).toISOString();
      if ((ev.location || "") !== (a.location || "")) patch.location = ev.location || "";
      if (ev.id !== a.google_event_id) patch.google_event_id = ev.id;
      if (Object.keys(patch).length) {
        await admin.from("appointments").update({ ...patch, sync_state: "synced", sync_error: null }).eq("id", a.id);
        changed++;
      }
    }
    page = r.data.nextPageToken;
    if (!page) break;
  }
  await admin.from("google_accounts").update({ last_sync_at: started, last_error: null }).eq("member_email", member);
  return changed;
}

// ---------- Client birthdays -> yearly all-day events ----------
function parseBday(t: string): { m: number; d: number } | null {
  const s = String(t || "").trim(); if (!s) return null;
  let m = 0, d = 0, r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (r) { m = +r[2]; d = +r[3]; }
  else if ((r = s.match(/^(\d{1,2})[\/.-](\d{1,2})/))) { m = +r[1]; d = +r[2]; }
  else {
    const p = Date.parse(s.replace(/,?\s*\d{4}$/, "") + " 2000");
    if (isNaN(p)) return null;
    const x = new Date(p); m = x.getMonth() + 1; d = x.getDate();
  }
  if (!m || !d || m > 12 || d > 31) return null;
  return { m, d };
}
const pad = (n: number) => String(n).padStart(2, "0");
async function birthdays(admin: Admin, member: string) {
  const token = await accessToken(admin, member);
  if (!token) return 0;
  const { data: mem } = await admin.from("members").select("display_name").ilike("email", member).maybeSingle();
  const owner = mem?.display_name || "";
  const { data: cl } = await admin.from("clients").select("id,first_name,last_name,birthday,owner").eq("owner", owner);
  const { data: have } = await admin.from("birthday_events").select("*").eq("member_email", member);
  const byClient = new Map((have ?? []).map((h: any) => [h.client_id, h]));
  const want = new Set<string>();
  const year = new Date().getFullYear();
  let n = 0;
  for (const c of cl ?? []) {
    const bd = parseBday(c.birthday);
    if (!bd) continue;
    want.add(c.id);
    const summary = `🎂 ${clientName(c) || "Client"}'s birthday`;
    const prev: any = byClient.get(c.id);
    if (prev && prev.birthday_text === c.birthday && prev.summary === summary) continue;
    const start = `${year}-${pad(bd.m)}-${pad(bd.d)}`;
    const endD = new Date(Date.UTC(year, bd.m - 1, bd.d + 1));
    const body = {
      summary,
      description: "Client birthday from the A&A Client Book",
      start: { date: start },
      end: { date: endD.toISOString().slice(0, 10) },
      recurrence: ["RRULE:FREQ=YEARLY"],
      transparency: "transparent",
      // 9am the day before, and 9am a week before
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 900 }, { method: "popup", minutes: 9540 }] },
      extendedProperties: { private: { aa_bday: "1", aa_client_id: c.id } },
    };
    let r;
    if (prev) {
      r = await g(token, `${CAL}/${encodeURIComponent(prev.google_event_id)}`, "PUT", body);
      if (r.status === 404 || r.status === 410) r = null;
    }
    if (!r) r = await g(token, CAL, "POST", body);
    if (!r.ok) continue;
    await admin.from("birthday_events").upsert({ client_id: c.id, member_email: member, google_event_id: r.data.id, birthday_text: c.birthday, summary });
    n++;
  }
  // Remove birthdays for clients that were deleted, reassigned, or lost their birthday.
  for (const h of have ?? []) {
    if (want.has(h.client_id)) continue;
    const r = await g(token, `${CAL}/${encodeURIComponent(h.google_event_id)}`, "DELETE");
    if (r.ok || r.status === 404 || r.status === 410) {
      await admin.from("birthday_events").delete().eq("client_id", h.client_id).eq("member_email", member);
      n++;
    }
  }
  return n;
}

async function syncMember(admin: Admin, member: string) {
  const pushed = await pushPending(admin, member);
  const pulled = await pull(admin, member);
  const bdays = await birthdays(admin, member);
  return { pushed, pulled, birthdays: bdays };
}

// ---------- HTTP ----------
const page = (msg: string, ret = "calendar") => Response.redirect(`${APP_URL}#${ret === "expenses" ? "expenses" : "calendar"}?gcal=${encodeURIComponent(msg)}`, 302);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const url = new URL(req.url);

  // Google sends people back here after they approve access.
  if (req.method === "GET" && (url.searchParams.has("code") || url.searchParams.has("error"))) {
    const state = url.searchParams.get("state") || "";
    const { data: st } = await admin.from("oauth_states").select("*").eq("state", state).maybeSingle();
    await admin.from("oauth_states").delete().eq("state", state);
    if (!st || Date.now() - new Date(st.created_at).getTime() > 30 * 60e3) return page("expired");
    const ret = st.ret || "calendar";
    if (url.searchParams.has("error")) return page("denied", ret);
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code: url.searchParams.get("code")!, client_id: CID, client_secret: CSEC, redirect_uri: REDIRECT, grant_type: "authorization_code" }),
    });
    const j = await r.json().catch(() => ({}));
    if (!j.refresh_token) return page("failed", ret);
    const ads = String(j.scope || "").includes("auth/adwords");
    let gEmail = "";
    try { gEmail = JSON.parse(atob(j.id_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email || ""; } catch { /* ignore */ }
    await admin.from("google_accounts").upsert({ member_email: st.member_email, google_email: gEmail, refresh_token: j.refresh_token, ads, last_sync_at: null, last_error: null, connected_at: new Date().toISOString() });
    tokenCache.set(st.member_email, j.access_token);
    try { await syncMember(admin, st.member_email); } catch { /* the 15-minute sync will catch up */ }
    return page(ret === "expenses" ? (ads ? "ads_connected" : "ads_missing") : "connected", ret);
  }

  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }

  // Scheduled run
  const cronKey = req.headers.get("x-cron-secret");
  if (cronKey) {
    const { data: cs } = await admin.from("app_settings").select("value").eq("key", "cron_secret").maybeSingle();
    if (!cs?.value || cs.value !== cronKey) return json({ error: "bad_secret" }, 401);
    await admin.from("oauth_states").delete().lt("created_at", new Date(Date.now() - 3600e3).toISOString());
    const { data: accts } = await admin.from("google_accounts").select("member_email");
    const out: Record<string, unknown> = {};
    for (const a of accts ?? []) { try { out[a.member_email] = await syncMember(admin, a.member_email); } catch (e) { out[a.member_email] = String(e); } }
    return json({ ok: true, members: out });
  }

  // Everything else needs a signed-in team member.
  const jwt = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  const { data: u } = await admin.auth.getUser(jwt);
  const member = u?.user?.email?.toLowerCase();
  if (!member) return json({ error: "not_signed_in" }, 401);
  const { data: m } = await admin.from("members").select("email").ilike("email", member).maybeSingle();
  if (!m) return json({ error: "not_a_member" }, 403);
  const configured = !!(CID && CSEC);

  switch (body.action) {
    case "start": {
      if (!configured) return json({ error: "google_not_configured" });
      const state = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
      await admin.from("oauth_states").insert({ state, member_email: member, ret: body.ads ? "expenses" : "calendar" });
      const q = new URLSearchParams({
        client_id: CID, redirect_uri: REDIRECT, response_type: "code", access_type: "offline", prompt: "consent",
        include_granted_scopes: "true", login_hint: member, state,
        scope: "openid email https://www.googleapis.com/auth/calendar.events" + (body.ads ? " https://www.googleapis.com/auth/adwords" : ""),
      });
      return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` });
    }
    case "status": {
      const { data: a } = await admin.from("google_accounts").select("google_email,last_sync_at,last_error,connected_at").eq("member_email", member).maybeSingle();
      const { data: all } = await admin.from("google_accounts").select("member_email");
      return json({ configured, connected: !!a, ...(a || {}), connected_members: (all ?? []).map((x: any) => x.member_email) });
    }
    case "disconnect": {
      const token = await accessToken(admin, member);
      const { data: acct } = await admin.from("google_accounts").select("refresh_token").eq("member_email", member).maybeSingle();
      if (token) {
        const { data: bd } = await admin.from("birthday_events").select("google_event_id").eq("member_email", member);
        for (const b of bd ?? []) await g(token, `${CAL}/${encodeURIComponent(b.google_event_id)}`, "DELETE");
      }
      if (acct) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(acct.refresh_token)}`, { method: "POST" }).catch(() => {});
      await admin.from("birthday_events").delete().eq("member_email", member);
      await admin.from("google_accounts").delete().eq("member_email", member);
      await admin.from("appointments").update({ google_event_id: null, sync_state: "local" }).eq("owner_email", member);
      return json({ ok: true });
    }
    case "push": {
      const { data: a } = await admin.from("appointments").select("*").eq("id", body.id).maybeSingle();
      if (!a) return json({ error: "not_found" }, 404);
      if (a.owner_email !== member) return json({ error: "not_yours" }, 403);
      return json({ result: await pushOne(admin, a) });
    }
    case "delete": {
      const { data: a } = await admin.from("appointments").select("*").eq("id", body.id).maybeSingle();
      if (!a) return json({ ok: true });
      if (a.owner_email !== member) return json({ error: "not_yours" }, 403);
      if (a.google_event_id) {
        const token = await accessToken(admin, member);
        if (token) await g(token, `${CAL}/${encodeURIComponent(a.google_event_id)}?sendUpdates=${a.invite_client ? "all" : "none"}`, "DELETE");
      }
      await admin.from("appointments").delete().eq("id", a.id);
      return json({ ok: true });
    }
    case "sync":
      return json(await syncMember(admin, member));
    default:
      return json({ error: "unknown_action" }, 400);
  }
});
