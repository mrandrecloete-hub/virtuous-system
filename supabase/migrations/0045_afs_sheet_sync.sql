-- Two-way sync between the AFS tracker and its Google Sheet (integrations/afs-sheet-sync.gs).
-- The sheet signs in with its own sync key, which can only reach the 'afs:*' rows of client_sheet.
-- Only a hash of the key is stored. Running this file shows a NEW key (the old one stops working). Needs 0044.
create table if not exists afs_sync (
  one boolean primary key default true check (one),
  key_hash text not null,
  base jsonb not null default '{}'::jsonb
);
alter table afs_sync enable row level security;
revoke all on afs_sync from anon, authenticated;

create or replace function client_sheet_touch() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := clock_timestamp(); return new; end $$;
drop trigger if exists client_sheet_touch on client_sheet;
create trigger client_sheet_touch before update on client_sheet for each row execute function client_sheet_touch();

create or replace function afs_sync_new_key() returns text language plpgsql security definer set search_path = public as $$
declare k text := 'afs_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into afs_sync(one, key_hash) values (true, encode(sha256(convert_to(k, 'utf8')), 'hex'))
  on conflict (one) do update set key_hash = excluded.key_hash;
  return k;
end $$;

create or replace function afs_sync_check(p_key text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from afs_sync where key_hash = encode(sha256(convert_to(coalesce(p_key,''), 'utf8')), 'hex')) then
    raise exception 'The sync key is not valid';
  end if;
end $$;

-- cheap "has anything changed in the app?" check
create or replace function afs_sync_stamp(p_key text) returns text language plpgsql security definer set search_path = public as $$
begin
  perform afs_sync_check(p_key);
  return (select count(*)::text || '|' || coalesce(max(updated_at)::text, '') from client_sheet where sheet like 'afs:%');
end $$;

create or replace function afs_sync_read(p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform afs_sync_check(p_key);
  return jsonb_build_object(
    'base', (select base from afs_sync),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'sheet', sheet, 'pos', pos, 'cells', cells) order by sheet, pos)
                      from client_sheet where sheet like 'afs:%'), '[]'::jsonb));
end $$;

-- updates change a cell only if it still holds the value the sheet saw; inserts add rows at the end
create or replace function afs_sync_apply(p_key text, p_updates jsonb, p_inserts jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare u jsonb; i int; failed jsonb := '[]'::jsonb; n int;
begin
  perform afs_sync_check(p_key);
  for u, i in select value, ordinality - 1 from jsonb_array_elements(coalesce(p_updates, '[]'::jsonb)) with ordinality loop
    update client_sheet set cells = jsonb_set(cells, array[u->>'col'], to_jsonb(left(u->>'val', 2000)))
     where id = (u->>'id')::uuid and sheet like 'afs:%' and (u->>'col') ~ '^[A-Z]{1,2}$' and coalesce(cells->>(u->>'col'), '') = coalesce(u->>'old', '');
    get diagnostics n = row_count;
    if n = 0 then failed := failed || to_jsonb(i); end if;
  end loop;
  for u in select value from jsonb_array_elements(coalesce(p_inserts, '[]'::jsonb)) loop
    if u->>'sheet' not in ('afs:data', 'afs:weekly', 'afs:monthly', 'afs:settings') then raise exception 'Not an AFS tracker tab'; end if;
    insert into client_sheet(sheet, sheet_order, pos, cells)
    select u->>'sheet', 200, coalesce(max(pos), 0) + 1, u->'cells' from client_sheet where sheet = u->>'sheet';
  end loop;
  return jsonb_build_object('failed', failed);
end $$;

create or replace function afs_sync_save(p_key text, p_base jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  perform afs_sync_check(p_key);
  update afs_sync set base = p_base where one;
end $$;

revoke execute on function afs_sync_new_key(), afs_sync_check(text) from public, anon, authenticated;
grant execute on function afs_sync_stamp(text), afs_sync_read(text), afs_sync_apply(text, jsonb, jsonb), afs_sync_save(text, jsonb) to anon, authenticated;

select afs_sync_new_key() as copy_this_sync_key;
