-- Bottom tabs for the client spreadsheet: every row belongs to a sheet. The sheet imported before this is sheet ''.
-- Passwords are never stored: a data cell under any "password" heading of its own sheet must stay empty.
-- Safe to run more than once. Needs 0043.
alter table client_sheet add column if not exists sheet text not null default '' check (length(sheet) <= 80);
alter table client_sheet add column if not exists sheet_order int not null default 100;
alter table client_sheet drop constraint if exists client_sheet_pos_key;
create unique index if not exists client_sheet_sheet_pos on client_sheet (sheet, pos);
-- the old rule named column R, which holds other things on the new tabs
alter table client_sheet drop constraint if exists client_sheet_no_password;
alter table client_sheet add constraint client_sheet_no_password check (sheet <> '' or pos <= 0 or coalesce(cells->>'R','') = '');
create or replace function client_sheet_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if new.pos > 0 and exists (
    select 1 from client_sheet h, jsonb_each_text(h.cells) k
    where h.sheet = new.sheet and h.pos <= 0 and k.value ~* 'password' and coalesce(new.cells->>k.key,'') <> '') then
    raise exception 'Passwords are not stored in the client spreadsheet';
  end if;
  return new;
end $$;
drop trigger if exists client_sheet_guard on client_sheet;
create trigger client_sheet_guard before insert or update on client_sheet for each row execute function client_sheet_guard();
