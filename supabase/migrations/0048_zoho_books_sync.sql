-- Two-way sync between Zoho Books time entries and time_entries (Edge Function 'zoho-books'). Needs 0014, 0015, 0039.
-- One firm-wide Zoho Books connection made by an administrator. Tokens are readable only by the service role. Re-runnable.
create table if not exists zoho_books (
  id int primary key default 1 check (id = 1),
  refresh_token text, access_token text, access_expires_at timestamptz,
  org_id text, org_name text,
  oauth_state text, oauth_state_at timestamptz, oauth_user uuid, return_url text,
  enabled boolean not null default false,
  from_date date,
  function_url text,
  poke_key text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  lock_until timestamptz,
  last_sync_at timestamptz, last_result jsonb
);
insert into zoho_books(id) values (1) on conflict do nothing;
-- one row per app entry or Zoho entry that has been seen; no foreign key, so a deletion on either side is noticed
create table if not exists zoho_books_links (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid unique,
  zoho_id text unique,
  app_sig text, zoho_sig text,
  problem text,
  updated_at timestamptz not null default now()
);
alter table zoho_books enable row level security;
alter table zoho_books_links enable row level security;
revoke all on zoho_books, zoho_books_links from anon, authenticated;

-- the sync (service role) may set the billed flag from Zoho's invoice status
create or replace function time_entries_billed_guard() returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not has_perm('clients') then
    if tg_op = 'INSERT' and new.billed then raise exception 'not permitted'; end if;
    if tg_op = 'UPDATE' and new.billed is distinct from old.billed then raise exception 'not permitted'; end if;
  end if;
  return new;
end $$;

-- send changes at once (and every 10 minutes for changes made in Zoho)
create extension if not exists pg_net;
create extension if not exists pg_cron;
create or replace function zoho_books_poke() returns void language plpgsql security definer set search_path = public as $$
declare r zoho_books%rowtype;
begin
  select * into r from zoho_books where id = 1 and enabled and function_url is not null;
  if r.id is null then return; end if;
  perform net.http_post(url := r.function_url, body := jsonb_build_object('action', 'poke', 'key', r.poke_key),
                        headers := '{"Content-Type":"application/json"}'::jsonb);
end $$;
revoke execute on function zoho_books_poke() from public, anon, authenticated;
create or replace function zoho_books_changed() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    begin perform zoho_books_poke(); exception when others then null; end;   -- never block saving a timesheet
  end if;
  return null;
end $$;
drop trigger if exists time_entries_zoho_books on time_entries;
create trigger time_entries_zoho_books after insert or update on time_entries for each statement execute function zoho_books_changed();
select cron.schedule('zoho-books-sync', '*/10 * * * *', 'select zoho_books_poke()');
