-- Calendar: appointments + two-way Google Calendar sync + client birthdays (Dec 9, 2026)
create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients(id) on delete set null,
  owner_email text not null default lower(coalesce(auth.jwt()->>'email','')),
  kind text not null default 'Call' check (kind in ('Call','Viewing','Delivery','Follow-up','Other')),
  title text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  location text default '',
  notes text default '',
  invite_client boolean not null default false,
  status text not null default 'Scheduled' check (status in ('Scheduled','Done','Cancelled')),
  google_event_id text,
  sync_state text not null default 'pending' check (sync_state in ('pending','synced','error','local')),
  sync_error text,
  created_by text default lower(coalesce(auth.jwt()->>'email','')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index appointments_starts on public.appointments(starts_at);
create index appointments_client on public.appointments(client_id);
create unique index appointments_gevent on public.appointments(owner_email, google_event_id) where google_event_id is not null;
alter table public.appointments enable row level security;
create policy appt_read on public.appointments for select to authenticated using (private.is_member());
create policy appt_ins on public.appointments for insert to authenticated
  with check (private.is_member() and owner_email = lower(auth.jwt()->>'email'));
create policy appt_upd on public.appointments for update to authenticated
  using (private.is_member() and owner_email = lower(auth.jwt()->>'email'))
  with check (owner_email = lower(auth.jwt()->>'email'));
create policy appt_del on public.appointments for delete to authenticated
  using (private.is_member() and owner_email = lower(auth.jwt()->>'email'));
create trigger appointments_touch before update on public.appointments for each row execute function public.touch_updated_at();
alter publication supabase_realtime add table public.appointments;

-- Google connections: only the edge function (service role) touches these.
create table public.google_accounts (
  member_email text primary key,
  google_email text,
  refresh_token text not null,
  sync_token text,
  last_sync_at timestamptz,
  last_error text,
  connected_at timestamptz not null default now()
);
alter table public.google_accounts enable row level security;

create table public.oauth_states (
  state text primary key,
  member_email text not null,
  created_at timestamptz not null default now()
);
alter table public.oauth_states enable row level security;

create table public.birthday_events (
  client_id uuid not null, -- no FK: when a client is deleted the sync removes the Google event, then this row
  member_email text not null,
  google_event_id text not null,
  birthday_text text not null default '',
  summary text not null default '',
  primary key (client_id, member_email)
);
alter table public.birthday_events enable row level security;
