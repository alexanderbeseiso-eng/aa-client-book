# A&A Client Book

Private business card + client CRM for A&A Time Trading. Installs on a phone from Safari → Share → Add to Home Screen.

- **Front end:** static files served by GitHub Pages (no build step).
- **Data:** Supabase (`supabase/migrations/001_init.sql`). Only emails in the `members` table can read or write.
- **Shopify:** `supabase/functions/shopify-sync` pulls customers' email-list status, orders and spend. Needs `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET` secrets from a Dev Dashboard app with read_customers.

No client data lives in this repo.
