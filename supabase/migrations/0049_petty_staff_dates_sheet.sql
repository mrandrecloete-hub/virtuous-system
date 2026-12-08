-- (1) Staff may change the date of their own cash-taken entries (administrators: any entry). They still cannot update
--     cash_advances directly, so amounts and settlement stay protected.
-- (2) The Petty cash sheet page is open to every active employee: the saved sheets setting and the uploaded sheet files
--     (petty/<month>/sheets/ only; receipts, bank and cash scans stay restricted). Safe to run more than once.
create or replace function set_advance_date(p_id uuid, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare a cash_advances%rowtype; today date := (now() at time zone 'Africa/Windhoek')::date;
begin
  select * into a from cash_advances where id = p_id for update;
  if not found or not coalesce(is_admin() or (is_active() and a.user_id = auth.uid()), false) then raise exception 'not permitted'; end if;
  if p_date is null or p_date > today or p_date < date '2000-01-01' then raise exception 'invalid date'; end if;
  update cash_advances set taken_on = p_date,
    taken_at = (p_date + (a.taken_at at time zone 'Africa/Windhoek')::time) at time zone 'Africa/Windhoek'
    where id = p_id;
end $$;
revoke all on function set_advance_date(uuid, date) from public, anon;
grant execute on function set_advance_date(uuid, date) to authenticated;

drop policy if exists settings_petty_sheets_staff_add on app_settings;
create policy settings_petty_sheets_staff_add on app_settings for insert with check (key = 'petty_sheets' and is_active());
drop policy if exists settings_petty_sheets_staff_edit on app_settings;
create policy settings_petty_sheets_staff_edit on app_settings for update
  using (key = 'petty_sheets' and is_active()) with check (key = 'petty_sheets' and is_active());

do $$ begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists docs_petty_sheets_staff on storage.objects';
    execute $p$create policy docs_petty_sheets_staff on storage.objects for all
      using (bucket_id = 'documents' and name ~ '^petty/\d{4}-\d{2}/sheets/' and is_active())
      with check (bucket_id = 'documents' and name ~ '^petty/\d{4}-\d{2}/sheets/' and is_active())$p$;
  end if;
end $$;
