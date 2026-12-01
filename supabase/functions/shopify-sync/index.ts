// Pulls Shopify customers (email-list status, orders, spend, tags) into public.shopify_customers.
// Secrets (set in Supabase -> Edge Functions -> Secrets):
//   SHOPIFY_STORE          optional, defaults to the A&A store
//   SHOPIFY_CLIENT_ID      from the app in Shopify's Dev Dashboard (scope: read_customers)
//   SHOPIFY_CLIENT_SECRET  same app
// The function trades the client ID + secret for a short-lived Admin API token on each sync.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const Q = `query($a:String){customers(first:100,after:$a,sortKey:CREATED_AT,reverse:true){
  pageInfo{hasNextPage endCursor}
  nodes{id displayName defaultEmailAddress{emailAddress marketingState} numberOfOrders amountSpent{amount} tags createdAt}}}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Only signed-in members may trigger a sync.
  const cronKey = req.headers.get("x-cron-secret");
  let allowed = false;
  if (cronKey) {
    const { data: cs } = await admin.from("app_settings").select("value").eq("key", "cron_secret").maybeSingle();
    allowed = !!cs?.value && cs.value === cronKey;
  }
  if (!allowed) {
    const jwt = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data: u } = await admin.auth.getUser(jwt);
    const email = u?.user?.email?.toLowerCase();
    if (!email) return json({ error: "not_signed_in" }, 401);
    const { data: m } = await admin.from("members").select("email").ilike("email", email).maybeSingle();
    if (!m) return json({ error: "not_a_member" }, 403);
  }

  const store = Deno.env.get("SHOPIFY_STORE") || "0f4pmj-tv.myshopify.com", cid = Deno.env.get("SHOPIFY_CLIENT_ID"), csec = Deno.env.get("SHOPIFY_CLIENT_SECRET");
  if (!store || !cid || !csec) return json({ error: "shopify_not_configured" }, 200);
  const tr = await fetch(`https://${store}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: cid, client_secret: csec }),
  });
  const tj = await tr.json().catch(() => ({}));
  const token = tj?.access_token;
  if (!token) return json({ error: "shopify_auth_" + (tj?.error || tr.status), detail: tj?.error_description }, 200);

  const rows: Record<string, unknown>[] = [];
  let after: string | null = null;
  for (let i = 0; i < 50; i++) {
    const r = await fetch(`https://${store}/admin/api/2025-07/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query: Q, variables: { a: after } }),
    });
    if (!r.ok) return json({ error: "shopify_http_" + r.status }, 200);
    const body = await r.json();
    const c = body?.data?.customers;
    if (!c) return json({ error: "shopify_error", detail: body?.errors }, 200);
    for (const n of c.nodes) {
      rows.push({
        shopify_id: n.id,
        name: n.displayName ?? "",
        email: n.defaultEmailAddress?.emailAddress ?? "",
        marketing_state: n.defaultEmailAddress?.marketingState ?? "",
        orders: Number(n.numberOfOrders) || 0,
        spent: Number(n.amountSpent?.amount) || 0,
        tags: n.tags ?? [],
        created_at: n.createdAt,
        synced_at: new Date().toISOString(),
      });
    }
    if (!c.pageInfo.hasNextPage) break;
    after = c.pageInfo.endCursor;
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin.from("shopify_customers").upsert(rows.slice(i, i + 500));
    if (error) return json({ error: "db_" + error.message }, 200);
  }
  return json({ synced: rows.length });
});
