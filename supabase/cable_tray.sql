-- Supabase Dashboard > SQL Editor mein ye poori file ek dafa Run karein

-- Saved Sheet Rate aur Paint Rate (sirf 1 row)
create table if not exists public.cable_tray_rates (
  id int primary key default 1 check (id = 1),
  sheet_rate text not null default '',
  paint_rate text not null default '',
  updated_at timestamptz not null default now()
);

-- Saved calculations ki list
create table if not exists public.cable_tray_records (
  id bigint generated always as identity primary key,
  job_name text not null default '',
  data jsonb not null,
  created_by text,
  created_at timestamptz not null default now()
);

-- Browser se direct access band. Sirf server (service role key) access karta hai.
alter table public.cable_tray_rates enable row level security;
alter table public.cable_tray_records enable row level security;
