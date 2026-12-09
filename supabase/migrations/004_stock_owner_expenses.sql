-- Stock buckets + Expenses (Dec 9, 2026)

-- Stock: who owns it (Joint by default; Alexander or Arturo for a personal purchase)
-- and a third kind, 'on_call': a dealer can get it for us but we don't hold it.
alter table public.stock add column owner text not null default 'Joint' check (owner in ('Joint','Alexander','Arturo'));
alter table public.stock add column dealer text default '';
alter table public.stock drop constraint stock_kind_check;
alter table public.stock add constraint stock_kind_check check (kind in ('owned','consigned','on_call'));

-- Expenses
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null default current_date,
  amount numeric not null check (amount >= 0),
  category text not null,
  paid_by text not null default 'Alexander' check (paid_by in ('Alexander','Arturo')),
  split boolean not null default true,          -- 50/50 business expense; false = personal / not shared
  stock_id uuid references public.stock(id) on delete set null,
  note text default '',
  receipt_path text,
  source text not null default 'manual',          -- manual | meta | tiktok | google
  external_key text,                              -- e.g. meta:2026-12-08 (one row per platform per day)
  created_by text default lower(coalesce(auth.jwt()->>'email','')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index expenses_external on public.expenses(external_key) where external_key is not null;
create index expenses_spent on public.expenses(spent_on);
create index expenses_stock on public.expenses(stock_id);
alter table public.expenses enable row level security;
create policy expenses_all on public.expenses for all to authenticated using (private.is_member()) with check (private.is_member());
create trigger expenses_touch before update on public.expenses for each row execute function public.touch_updated_at();
alter publication supabase_realtime add table public.expenses;

-- Google Ads uses the same Google sign-in as the calendar, with the Ads scope added.
alter table public.google_accounts add column ads boolean not null default false;
alter table public.oauth_states add column ret text;
