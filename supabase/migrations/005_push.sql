-- Push notifications for the installed app (Dec 11, 2026)
-- Each phone that taps "Turn on notifications" saves its push subscription here.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  email text not null default lower(coalesce(auth.jwt()->>'email','')),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  ua text default '',
  created_at timestamptz not null default now(),
  last_ok timestamptz
);
alter table public.push_subscriptions enable row level security;
create policy push_own on public.push_subscriptions for all to authenticated
  using (private.is_member() and email = lower(coalesce(auth.jwt()->>'email','')))
  with check (private.is_member() and email = lower(coalesce(auth.jwt()->>'email','')));

-- VAPID keys (generated once by the push function) and a log so nothing is announced twice.
-- RLS on with no policies: only the service role (edge functions) can read them.
create table public.push_keys (id int primary key default 1 check (id = 1), public_key text not null, private_key text not null, created_at timestamptz not null default now());
alter table public.push_keys enable row level security;
create table public.push_log (key text primary key, sent_at timestamptz not null default now());
alter table public.push_log enable row level security;

-- New website leads (sourcing or sell) ping the push function right away.
create or replace function private.push_new_lead() returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare s text;
begin
  if coalesce(new.source,'') ilike 'website%' then
    select value into s from public.app_settings where key = 'cron_secret';
    perform net.http_post(
      url := 'https://gyrhwzygfounnnixisij.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type','application/json','x-cron-secret', coalesce(s,'')),
      body := jsonb_build_object('action','lead','id', new.id));
  end if;
  return new;
end $$;
create trigger clients_push_new_lead after insert on public.clients for each row execute function private.push_new_lead();

-- Hourly check for follow-ups that came due and stock that hasn't moved (quiet 8pm-8am Pacific, inside the function).
select cron.schedule('aa-push-hourly', '4 * * * *', $$
  select net.http_post(
    url := 'https://gyrhwzygfounnnixisij.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from public.app_settings where key = 'cron_secret')),
    body := '{"action":"scheduled"}'::jsonb);
$$);
