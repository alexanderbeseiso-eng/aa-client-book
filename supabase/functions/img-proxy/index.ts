// Fetches a watch photo from a pasted image link and hands it back with CORS headers,
// so the app can draw it into the sourcing request image. Members only.
// GET ?url=https://… → the image bytes (image/* only, up to 15 MB).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const PRIVATE = /^(localhost|.*\.local|.*\.internal|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?f[cd][0-9a-f]{2}:|\[?fe80:)/i;
const MAX = 15 * 1024 * 1024;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const jwt = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  const { data: u } = await admin.auth.getUser(jwt); const em = u?.user?.email?.toLowerCase();
  if (!em) return json({ error: "not_signed_in" }, 401);
  const { data: m } = await admin.from("members").select("email").ilike("email", em).maybeSingle();
  if (!m) return json({ error: "not_a_member" }, 403);

  let target: URL;
  try { target = new URL(new URL(req.url).searchParams.get("url") || ""); } catch { return json({ error: "bad_url" }, 400); }
  if (target.protocol !== "https:" || PRIVATE.test(target.hostname)) return json({ error: "bad_url" }, 400);

  let r: Response;
  try {
    r = await fetch(target, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", "Accept": "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8" }, signal: AbortSignal.timeout(12000) });
  } catch { return json({ error: "fetch_failed" }, 502); }
  if (!r.ok) return json({ error: "upstream_" + r.status }, 502);
  if (PRIVATE.test(new URL(r.url).hostname)) return json({ error: "bad_url" }, 400);
  const type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!type.startsWith("image/") || type.includes("svg")) return json({ error: "not_an_image" }, 415);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.byteLength > MAX) return json({ error: "too_large" }, 413);
  return new Response(buf, { headers: { ...cors, "Content-Type": type, "Cache-Control": "private, max-age=3600" } });
});
