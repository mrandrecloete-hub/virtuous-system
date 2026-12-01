-- ITAS vault: tax-portal logins, ENCRYPTED IN THE BROWSER before they are saved (the team passphrase is never sent or stored).
-- Only people in itas_access (chosen by an administrator) can read or write. Safe to run more than once.
create table if not exists itas_access (
  user_id uuid primary key references profiles(id) on delete cascade,
  added_by uuid default auth.uid(),
  added_at timestamptz not null default now()
);
create table if not exists itas_vault (
  id int primary key default 1 check (id = 1),
  salt text not null check (char_length(salt) between 16 and 64),
  iters int not null check (iters >= 600000),
  chk text not null check (chk like 'v1.%')
);
create table if not exists itas_logins (
  id uuid primary key default gen_random_uuid(),
  client text not null check (char_length(client) between 1 and 160),
  data text not null check (data ~ '^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$' and char_length(data) <= 8000),
  kid text not null,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
create table if not exists itas_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid not null,
  action text not null check (action in ('unlock','reveal','copy','import','add','edit','delete','passphrase','access','reset')),
  client text check (client is null or char_length(client) <= 160)
);

create or replace function itas_can() returns boolean language sql stable security definer set search_path = public as $$
  select is_active() and exists (select 1 from itas_access where user_id = auth.uid())
$$;

alter table itas_access enable row level security;
alter table itas_vault enable row level security;
alter table itas_logins enable row level security;
alter table itas_log enable row level security;
revoke all on itas_access, itas_vault, itas_logins, itas_log from anon;

drop policy if exists itas_access_read on itas_access;
create policy itas_access_read on itas_access for select using (is_active() and (user_id = auth.uid() or is_admin()));
drop policy if exists itas_access_add on itas_access;
create policy itas_access_add on itas_access for insert with check (is_admin());
drop policy if exists itas_access_del on itas_access;
create policy itas_access_del on itas_access for delete using (is_admin());

drop policy if exists itas_vault_read on itas_vault;
create policy itas_vault_read on itas_vault for select using (itas_can());
drop policy if exists itas_vault_new on itas_vault;
create policy itas_vault_new on itas_vault for insert with check (itas_can() and is_admin());

drop policy if exists itas_logins_read on itas_logins;
create policy itas_logins_read on itas_logins for select using (itas_can());
drop policy if exists itas_logins_add on itas_logins;
create policy itas_logins_add on itas_logins for insert with check (itas_can() and kid = (select salt from itas_vault));
drop policy if exists itas_logins_edit on itas_logins;
create policy itas_logins_edit on itas_logins for update using (itas_can()) with check (itas_can() and kid = (select salt from itas_vault));
drop policy if exists itas_logins_del on itas_logins;
create policy itas_logins_del on itas_logins for delete using (itas_can());

drop policy if exists itas_log_read on itas_log;
create policy itas_log_read on itas_log for select using (is_admin());

-- the only way to write the log: the database fills in who and when
create or replace function itas_note(p_action text, p_client text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (itas_can() or is_admin()) then raise exception 'Not allowed'; end if;
  insert into itas_log (user_id, action, client) values (auth.uid(), p_action, left(p_client, 160));
end $$;

-- change the passphrase: every entry is re-encrypted in the browser and swapped in one transaction
create or replace function itas_rekey(p_old text, p_salt text, p_iters int, p_chk text, p_rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare n int; total int;
begin
  if not (itas_can() and is_admin()) then raise exception 'Not allowed'; end if;
  lock table itas_logins in exclusive mode;
  update itas_vault set salt = p_salt, iters = p_iters, chk = p_chk where id = 1 and salt = p_old;
  if not found then raise exception 'The vault changed. Lock it, unlock again and retry.'; end if;
  select count(*) into total from itas_logins;
  update itas_logins l set data = r.data, kid = p_salt, updated_by = auth.uid(), updated_at = now()
    from jsonb_to_recordset(p_rows) as r(id uuid, data text) where l.id = r.id;
  get diagnostics n = row_count;
  if n <> total then raise exception 'Entries changed while re-encrypting. Nothing was changed; retry.'; end if;
  insert into itas_log (user_id, action) values (auth.uid(), 'passphrase');
end $$;

-- forgotten passphrase: removes every saved login (they cannot be recovered)
create or replace function itas_reset() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (itas_can() and is_admin()) then raise exception 'Not allowed'; end if;
  delete from itas_logins where true;
  delete from itas_vault where true;
  insert into itas_log (user_id, action) values (auth.uid(), 'reset');
end $$;

revoke all on function itas_can(), itas_note(text,text), itas_rekey(text,text,int,text,jsonb), itas_reset() from public, anon;
grant execute on function itas_can(), itas_note(text,text), itas_rekey(text,text,int,text,jsonb), itas_reset() to authenticated;
grant select, insert, delete on itas_access to authenticated;
grant select, insert on itas_vault to authenticated;
grant select, insert, update, delete on itas_logins to authenticated;
grant select on itas_log to authenticated;
