-- Client list and VAT list (everyone who is signed in can read, add and edit; only administrators delete).
-- client_list: the firm's clients. vat_returns: one row per client and VAT period (the period is the month it ends, YYYY-MM).
-- The due-date rule lives in app_settings key 'vat_settings' (administrators change it). Safe to run more than once.
create table if not exists client_list (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  kind text not null default 'Other' check (kind in ('Close corporation','Private company','Public company','Section 21 company','Trust','Sole proprietor','Partnership','Individual','Other')),
  reg_no text check (reg_no is null or char_length(reg_no) <= 40),
  tin text check (tin is null or char_length(tin) <= 30),
  vat_registered boolean not null default false,
  vat_no text check (vat_no is null or char_length(vat_no) <= 30),
  vat_ptype text check (vat_ptype is null or vat_ptype in ('','m','o','e','q','s')),
  contact text check (contact is null or char_length(contact) <= 80),
  email text check (email is null or char_length(email) <= 120),
  phone text check (phone is null or char_length(phone) <= 40),
  address text check (address is null or char_length(address) <= 300),
  fye_month int check (fye_month is null or fye_month between 1 and 12),
  assigned text check (assigned is null or char_length(assigned) <= 80),
  status text not null default 'Active' check (status in ('Active','Inactive')),
  notes text check (notes is null or char_length(notes) <= 800),
  created_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists client_list_name_uq on client_list (lower(name));
create index if not exists client_list_status on client_list (status, name);

create table if not exists vat_returns (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references client_list(id) on delete cascade,
  period text not null check (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status text not null default 'Not started' check (status in ('Not started','In progress','In review','Submitted','Paid / settled')),
  submitted_on date,
  reference text check (reference is null or char_length(reference) <= 60),
  output_vat numeric(14,2) not null default 0,
  input_vat numeric(14,2) not null default 0,
  notes text check (notes is null or char_length(notes) <= 500),
  prepared_by text check (prepared_by is null or char_length(prepared_by) <= 80),
  updated_by uuid references profiles(id) default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (client_id, period)
);
create index if not exists vat_returns_period on vat_returns (period);

create or replace function cv_touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists client_list_touch on client_list;
create trigger client_list_touch before update on client_list for each row execute function cv_touch();
drop trigger if exists vat_returns_touch on vat_returns;
create trigger vat_returns_touch before update on vat_returns for each row execute function cv_touch();

alter table client_list enable row level security;
alter table vat_returns enable row level security;
drop policy if exists client_list_read on client_list;
create policy client_list_read on client_list for select using (is_active());
drop policy if exists client_list_add on client_list;
create policy client_list_add on client_list for insert with check (is_active());
drop policy if exists client_list_edit on client_list;
create policy client_list_edit on client_list for update using (is_active()) with check (is_active());
drop policy if exists client_list_del on client_list;
create policy client_list_del on client_list for delete using (is_admin());
drop policy if exists vat_returns_read on vat_returns;
create policy vat_returns_read on vat_returns for select using (is_active());
drop policy if exists vat_returns_add on vat_returns;
create policy vat_returns_add on vat_returns for insert with check (is_active());
drop policy if exists vat_returns_edit on vat_returns;
create policy vat_returns_edit on vat_returns for update using (is_active()) with check (is_active());
drop policy if exists vat_returns_del on vat_returns;
create policy vat_returns_del on vat_returns for delete using (is_admin());
grant select, insert, update, delete on client_list, vat_returns to authenticated;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'audit_client_list' and tgrelid = 'client_list'::regclass) then perform audit_attach('client_list'); end if;
  if not exists (select 1 from pg_trigger where tgname = 'audit_vat_returns' and tgrelid = 'vat_returns'::regclass) then perform audit_attach('vat_returns'); end if;
end $$;
