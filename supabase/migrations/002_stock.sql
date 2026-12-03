-- Stock: watches A&A owns or holds on consignment (applied Dec 3, 2026)
create table public.stock (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'owned' check (kind in ('owned','consigned')),
  status text not null default 'Intake' check (status in ('Intake','Listed','Pending','Sold','Paid out','Returned')),
  status_dates jsonb not null default '{}'::jsonb,
  brand_model text not null default '', reference text default '', serial text default '', year text default '',
  set_includes text default '', condition text default '',
  price numeric, cost numeric,
  consignor_id uuid references public.clients(id) on delete set null,
  commission_pct numeric default 10, agreed_value numeric, term_start date, term_days int default 60, contract_status text default 'Not sent',
  listings jsonb not null default '{}'::jsonb,
  buyer_id uuid references public.clients(id) on delete set null, sold_price numeric, sold_on date, paid_out_on date,
  photo_path text, image_url text, notes text default '',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.stock enable row level security;
create policy stock_all on public.stock for all to authenticated using (private.is_member()) with check (private.is_member());
create trigger stock_touch before update on public.stock for each row execute function public.touch_updated_at();
alter publication supabase_realtime add table public.stock;
