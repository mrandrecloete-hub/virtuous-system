-- The firm's client spreadsheet inside the Client list page: one row per sheet row, cells as {column letter: text}.
-- pos 0 and -1 hold the heading rows. Signed-in active staff read/add/edit; only administrators delete.
-- ITAS passwords are never stored (column R of the data rows must stay empty). Safe to run more than once.
create table if not exists client_sheet (
  id uuid primary key default gen_random_uuid(),
  pos int not null unique,
  cells jsonb not null default '{}'::jsonb check (jsonb_typeof(cells) = 'object' and pg_column_size(cells) < 60000),
  fills jsonb not null default '{}'::jsonb check (jsonb_typeof(fills) = 'object'),
  updated_by uuid references profiles(id) default auth.uid(),
  updated_at timestamptz not null default now(),
  constraint client_sheet_no_password check (pos <= 0 or coalesce(cells->>'R','') = '')
);
-- change one cell without overwriting what someone else typed in the same row
create or replace function client_sheet_set(p_id uuid, p_col text, p_val text) returns void
language sql security invoker set search_path = public as $$
  update client_sheet set cells = jsonb_set(cells, array[p_col], to_jsonb(left(p_val, 2000))), updated_by = auth.uid(), updated_at = now()
  where id = p_id and p_col ~ '^[A-Z]{1,2}$';
$$;
alter table client_sheet enable row level security;
drop policy if exists client_sheet_read on client_sheet;
create policy client_sheet_read on client_sheet for select using (is_active());
drop policy if exists client_sheet_add on client_sheet;
create policy client_sheet_add on client_sheet for insert with check (is_active());
drop policy if exists client_sheet_edit on client_sheet;
create policy client_sheet_edit on client_sheet for update using (is_active()) with check (is_active());
drop policy if exists client_sheet_del on client_sheet;
create policy client_sheet_del on client_sheet for delete using (is_admin());
grant select, insert, update, delete on client_sheet to authenticated;
grant execute on function client_sheet_set(uuid, text, text) to authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'audit_client_sheet' and tgrelid = 'client_sheet'::regclass) then perform audit_attach('client_sheet'); end if;
end $$;
