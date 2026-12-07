do $workspace_refresh_prerequisites$
begin
  if to_regclass('public.organizations') is null
    or to_regclass('public.organization_members') is null
    or to_regclass('public.opportunities') is null
    or to_regclass('public.activities') is null
    or to_regclass('public.profiles') is null
  then
    raise exception 'Workspace refresh prerequisites are missing. Run supabase/schema.sql and the required earlier patches, then retry this patch.';
  end if;
end
$workspace_refresh_prerequisites$;

alter table public.activities
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists created_by_name text;

create or replace function public.capture_activity_creator()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null then
    new.created_by := auth.uid();
    new.created_by_name := coalesce(
      (select nullif(btrim(full_name), '') from public.profiles where id = auth.uid()),
      'Team member'
    );
  end if;
  return new;
end;
$$;

revoke all on function public.capture_activity_creator() from public, anon, authenticated;

drop trigger if exists activities_capture_creator on public.activities;
create trigger activities_capture_creator
before insert on public.activities
for each row execute function public.capture_activity_creator();

create or replace function public.opportunity_duplicate_exists(
  target_organization_id uuid,
  target_company text,
  target_value numeric,
  target_expected_close_date date
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_organization_member(target_organization_id) then
    raise exception 'You do not have access to this organization.';
  end if;
  if nullif(btrim(target_company), '') is null
    or target_value is null
    or target_value <= 0
    or target_expected_close_date is null
  then
    raise exception 'Company, deal value, and expected close date are required.';
  end if;

  return exists (
    select 1
    from public.opportunities
    where organization_id = target_organization_id
      and lower(btrim(company)) = lower(btrim(target_company))
      and value = target_value
      and expected_close_date = target_expected_close_date
  );
end;
$$;

revoke all on function public.opportunity_duplicate_exists(uuid, text, numeric, date) from public, anon, authenticated;
grant execute on function public.opportunity_duplicate_exists(uuid, text, numeric, date) to authenticated;

notify pgrst, 'reload schema';
