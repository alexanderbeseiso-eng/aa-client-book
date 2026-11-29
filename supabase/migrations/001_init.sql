-- A&A Client Book: schema, access rules
-- Only emails listed in public.members can read or write anything.

create extension if not exists pgcrypto;

create table if not exists public.members (
  email text primary key,
  display_name text not null
);

create or replace function public.is_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.members
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  first_name text not null default '',
  last_name text not null default '',
  status text not null default 'New Lead'
    check (status in ('New Lead','Awaiting Response','In Conversation','Quoted','Sourcing','Bought','No Response','Backed Out')),
  owner text not null default 'Alexander',
  phone text default '',
  email text default '',
  location text default '',
  instagram text default '',
  tiktok text default '',
  linkedin text default '',
  watch_requested text default '',
  budget text default '',
  deal_value numeric,
  set_includes text default '',
  source text default '',
  previous_purchases text default '',
  notes text default '',
  last_emailed date,
  last_reply date,
  pref_brands text default '',
  pref_models text default '',
  dial_color text default '',
  case_size text default '',
  wrist_size text default '',
  new_or_vintage text default '',
  birthday text default '',
  anniversary text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.timeline (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  happened_on date not null default current_date,
  kind text not null default 'Note',
  body text not null default '',
  created_by text default (auth.jwt() ->> 'email'),
  created_at timestamptz not null default now()
);
create index if not exists timeline_client_idx on public.timeline(client_id, happened_on desc);

create table if not exists public.shopify_customers (
  shopify_id text primary key,
  name text default '',
  email text default '',
  marketing_state text default '',
  orders integer default 0,
  spent numeric default 0,
  tags text[] default '{}',
  created_at timestamptz,
  synced_at timestamptz not null default now()
);
create index if not exists shopify_email_idx on public.shopify_customers(lower(email));

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists clients_touch on public.clients;
create trigger clients_touch before update on public.clients
for each row execute function public.touch_updated_at();

alter table public.members enable row level security;
alter table public.clients enable row level security;
alter table public.timeline enable row level security;
alter table public.shopify_customers enable row level security;

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated using (public.is_member());

drop policy if exists clients_all on public.clients;
create policy clients_all on public.clients for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists timeline_all on public.timeline;
create policy timeline_all on public.timeline for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists shopify_read on public.shopify_customers;
create policy shopify_read on public.shopify_customers for select to authenticated using (public.is_member());
-- shopify_customers is written only by the shopify-sync edge function (service role).

-- live updates in the app when Arturo or you change something
do $$ begin
  alter publication supabase_realtime add table public.clients, public.timeline;
exception when others then null; end $$;

-- Team members are added directly in Supabase (kept out of this public repo):
-- insert into public.members (email, display_name) values ('you@example.com', 'Name');

-- 002: keep the membership check out of the public API
create schema if not exists private;
create or replace function private.is_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
revoke all on function private.is_member() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_member() to authenticated;
drop policy members_read on public.members;
drop policy clients_all on public.clients;
drop policy timeline_all on public.timeline;
drop policy shopify_read on public.shopify_customers;
create policy members_read on public.members for select to authenticated using (private.is_member());
create policy clients_all on public.clients for all to authenticated using (private.is_member()) with check (private.is_member());
create policy timeline_all on public.timeline for all to authenticated using (private.is_member()) with check (private.is_member());
create policy shopify_read on public.shopify_customers for select to authenticated using (private.is_member());
drop function public.is_member();
