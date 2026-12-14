-- SalesFlow patch 15 — Supabase security and performance hardening.
-- Run after patch-14-finance-followups.sql.
-- Safe to run more than once.
--
-- Fixes these advisor warnings:
--   * a trigger function was callable as an RPC
--   * two helper functions had no fixed search_path
--   * one duplicate index on organization_members
--   * auth_rls_initplan on churn_records
--   * multiple_permissive_policies on activities, churn_records,
--     invitations, opportunities and organization_members

-- ============================================================
-- 1. A trigger function is not an RPC
-- ============================================================
revoke all on function public.guard_closed_won_stage() from public, anon, authenticated;

-- ============================================================
-- 2. Fixed search_path on the two flagged helpers
-- ============================================================
do $$
begin
  begin
    execute 'alter function public.backfill_account_contacts() set search_path = public, pg_temp';
  exception when undefined_function then
    raise notice 'note: public.backfill_account_contacts() is missing';
  end;
  begin
    execute 'alter function public.touch_updated_at() set search_path = public, pg_temp';
  exception when undefined_function then
    raise notice 'note: public.touch_updated_at() is missing';
  end;
end $$;

-- ============================================================
-- 3. Drop the duplicate index on organization_members
--    Keep organization_members_org_user_uidx.
-- ============================================================
do $$
begin
  begin
    alter table public.organization_members
      drop constraint if exists organization_members_organization_id_user_id_key;
  exception when others then
    raise notice 'note: could not drop the duplicate constraint (%)', sqlerrm;
  end;
  begin
    execute 'drop index if exists public.organization_members_organization_id_user_id_key';
  exception when others then
    raise notice 'note: could not drop the duplicate index (%)', sqlerrm;
  end;
end $$;

create unique index if not exists organization_members_org_user_uidx
  on public.organization_members (organization_id, user_id);

-- ============================================================
-- 4. churn_records: one select policy, one update policy,
--    initplan-wrapped auth.uid(). Admin and owner keep their read
--    and update access. The insert rule is unchanged.
-- ============================================================
drop policy if exists churn_records_select on public.churn_records;
drop policy if exists churn_records_manager_select on public.churn_records;
drop policy if exists churn_records_manager_update on public.churn_records;
drop policy if exists churn_records_insert on public.churn_records;
drop policy if exists churn_records_update on public.churn_records;

create policy churn_records_select on public.churn_records
  for select using (
    public.is_organization_member(organization_id)
    and (
      public.is_organization_owner(organization_id)
      or public.has_organization_role(organization_id, array['admin'])
      or recorded_by = (select auth.uid())
      or exists (
        select 1
        from public.opportunities o
        where o.id = opportunity_id
          and o.organization_id = churn_records.organization_id
          and o.owner_id = (select auth.uid())
      )
    )
  );

create policy churn_records_insert on public.churn_records
  for insert with check (
    public.is_organization_member(organization_id)
    and recorded_by = (select auth.uid())
    and (
      public.is_organization_owner(organization_id)
      or exists (
        select 1
        from public.opportunities o
        where o.id = opportunity_id
          and o.organization_id = churn_records.organization_id
          and o.owner_id = (select auth.uid())
      )
    )
  );

create policy churn_records_update on public.churn_records
  for update using (
    public.is_organization_owner(organization_id)
    or public.has_organization_role(organization_id, array['admin'])
  )
  with check (
    public.is_organization_owner(organization_id)
    or public.has_organization_role(organization_id, array['admin'])
  );

-- ============================================================
-- 5. activities: fold the finance/admin read rule into the main
--    select policy.
-- ============================================================
drop policy if exists activities_select on public.activities;
drop policy if exists activities_manager_read on public.activities;

create policy activities_select on public.activities
  for select using (
    public.is_organization_owner(organization_id)
    or public.owns_opportunity(opportunity_id, organization_id)
    or public.has_organization_role(organization_id, array['admin', 'finance'])
  );

-- ============================================================
-- 6. invitations: one select policy for owner and admin.
-- ============================================================
drop policy if exists invitations_owner_select on public.invitations;
drop policy if exists invitations_manager_select on public.invitations;

create policy invitations_select on public.invitations
  for select using (public.has_organization_role(organization_id, array['owner', 'admin']));

-- ============================================================
-- 7. opportunities: fold the manager read rule into the main
--    select policy.
-- ============================================================
drop policy if exists opportunities_select on public.opportunities;
drop policy if exists opportunities_manager_read on public.opportunities;

create policy opportunities_select on public.opportunities
  for select using (
    public.is_organization_owner(organization_id)
    or (
      owner_id = (select auth.uid())
      and public.is_organization_member(organization_id)
      and deleted_at is null
    )
    or public.has_organization_role(organization_id, array['admin', 'finance'])
  );

-- ============================================================
-- 8. organization_members: one select policy.
-- ============================================================
drop policy if exists organization_members_select_self_or_owner on public.organization_members;
drop policy if exists organization_members_manager_read on public.organization_members;

create policy organization_members_select_self_or_owner on public.organization_members
  for select using (
    user_id = (select auth.uid())
    or public.is_organization_owner(organization_id)
    or public.has_organization_role(organization_id, array['admin', 'finance'])
  );

notify pgrst, 'reload schema';

-- ============================================================
-- Verification A — must return ZERO rows: a bare auth.uid() in a
-- policy outside a (select ...).
-- ============================================================
select schemaname, tablename, policyname
from pg_policies
where schemaname = 'public'
  and (
    (qual like '%auth.uid()%' and qual not like '%(select auth.uid())%')
    or (with_check like '%auth.uid()%' and with_check not like '%(select auth.uid())%')
  )
order by tablename, policyname;

-- ============================================================
-- Verification B — must return ZERO rows: more than one permissive
-- policy for the same (table, role, action).
-- ============================================================
select schemaname, tablename, roles, cmd, count(*) as policy_count
from pg_policies
where schemaname = 'public'
group by schemaname, tablename, roles, cmd
having count(*) > 1
order by tablename, cmd;
