-- Two-way sync between a Google Sheet and the Client list ('clients') or Task codes ('codes') tabs (integrations/sheet-sync.gs).
-- Each has its own key which can only reach its own tabs. Only hashes are stored.
-- Running this file shows NEW keys (old ones stop working). Needs 0044 and 0045.
create table if not exists sheet_sync (
  scope text primary key check (scope in ('clients','codes')),
  key_hash text not null,
  base jsonb not null default '{}'::jsonb
);
alter table sheet_sync enable row level security;
revoke all on sheet_sync from anon, authenticated;

create or replace function sheet_sync_new_key(p_scope text) returns text language plpgsql security definer set search_path = public as $$
declare k text := p_scope || '_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into sheet_sync(scope, key_hash) values (p_scope, encode(sha256(convert_to(k, 'utf8')), 'hex'))
  on conflict (scope) do update set key_hash = excluded.key_hash;
  return k;
end $$;

create or replace function sheet_sync_scope(p_key text) returns text language plpgsql security definer set search_path = public as $$
declare s text;
begin
  select scope into s from sheet_sync where key_hash = encode(sha256(convert_to(coalesce(p_key,''), 'utf8')), 'hex');
  if s is null then raise exception 'The sync key is not valid'; end if;
  return s;
end $$;

create or replace function sheet_sync_mine(p_scope text, p_sheet text) returns boolean language sql immutable as $$
  select p_sheet not like 'afs:%' and (p_sheet like 'tc:%') = (p_scope = 'codes')
$$;

create or replace function sheet_sync_stamp(p_key text) returns text language plpgsql security definer set search_path = public as $$
declare s text := sheet_sync_scope(p_key);
begin
  return (select count(*)::text || '|' || coalesce(max(updated_at)::text, '') from client_sheet where sheet_sync_mine(s, sheet));
end $$;

create or replace function sheet_sync_read(p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare s text := sheet_sync_scope(p_key);
begin
  return jsonb_build_object('scope', s,
    'base', (select base from sheet_sync where scope = s),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'sheet', sheet, 'pos', pos, 'cells', cells) order by sheet, pos)
                      from client_sheet where sheet_sync_mine(s, sheet)), '[]'::jsonb));
end $$;

-- data rows only (headings are never changed); a cell changes only if it still holds the value the sheet saw
create or replace function sheet_sync_apply(p_key text, p_updates jsonb, p_inserts jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare s text := sheet_sync_scope(p_key); u jsonb; i int; failed jsonb := '[]'::jsonb; n int;
begin
  for u, i in select value, ordinality - 1 from jsonb_array_elements(coalesce(p_updates, '[]'::jsonb)) with ordinality loop
    update client_sheet c set cells = jsonb_set(c.cells, array[u->>'col'], to_jsonb(left(u->>'val', 2000)))
     where c.id = (u->>'id')::uuid and c.pos > 0 and sheet_sync_mine(s, c.sheet) and (u->>'col') ~ '^[A-Z]{1,2}$'
       and coalesce(c.cells->>(u->>'col'), '') = coalesce(u->>'old', '')
       and not exists (select 1 from client_sheet h where h.sheet = c.sheet and h.pos <= 0 and coalesce(h.cells->>(u->>'col'), '') ~* 'pass ?word');
    get diagnostics n = row_count;
    if n = 0 then failed := failed || to_jsonb(i); end if;
  end loop;
  for u in select value from jsonb_array_elements(coalesce(p_inserts, '[]'::jsonb)) loop
    if not sheet_sync_mine(s, u->>'sheet') or not exists (select 1 from client_sheet where sheet = u->>'sheet') then raise exception 'Not a tab this key can add to'; end if;
    insert into client_sheet(sheet, sheet_order, pos, cells)
    select u->>'sheet', max(sheet_order), max(pos) + 1, u->'cells' from client_sheet where sheet = u->>'sheet';
  end loop;
  return jsonb_build_object('failed', failed);
end $$;

create or replace function sheet_sync_save(p_key text, p_base jsonb) returns void language plpgsql security definer set search_path = public as $$
declare s text := sheet_sync_scope(p_key);
begin
  update sheet_sync set base = p_base where scope = s;
end $$;

revoke execute on function sheet_sync_new_key(text), sheet_sync_scope(text) from public, anon, authenticated;
grant execute on function sheet_sync_stamp(text), sheet_sync_read(text), sheet_sync_apply(text, jsonb, jsonb), sheet_sync_save(text, jsonb) to anon, authenticated;

select sheet_sync_new_key('clients') as client_list_key, sheet_sync_new_key('codes') as task_codes_key;
