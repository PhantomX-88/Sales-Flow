-- PATCH 11 — Require active organization membership on every customer RLS branch

alter table public.accounts enable row level security;
alter table public.contacts enable row level security;

drop policy if exists accounts_select on public.accounts;
drop policy if exists accounts_update on public.accounts;
create policy accounts_select on public.accounts
  for select using (
    exists (
      select 1 from public.organization_members
      where organization_id = accounts.organization_id
        and user_id = (select auth.uid())
        and status = 'active'
        and role in ('owner', 'admin', 'sales_manager', 'viewer')
    )
    or (
      exists (
        select 1 from public.organization_members
        where organization_id = accounts.organization_id
          and user_id = (select auth.uid())
          and status = 'active'
      )
      and created_by = (select auth.uid())
    )
    or exists (
      select 1 from public.opportunities
      where organization_id = accounts.organization_id
        and account_id = accounts.id
        and owner_id = (select auth.uid())
        and deleted_at is null
        and exists (
          select 1 from public.organization_members
          where organization_id = accounts.organization_id
            and user_id = (select auth.uid())
            and status = 'active'
        )
    )
  );
create policy accounts_update on public.accounts
  for update
  using (
    exists (
      select 1 from public.organization_members
      where organization_id = accounts.organization_id
        and user_id = (select auth.uid())
        and status = 'active'
        and role in ('owner', 'admin', 'sales_manager')
    )
    or (
      exists (
        select 1 from public.organization_members
        where organization_id = accounts.organization_id
          and user_id = (select auth.uid())
          and status = 'active'
      )
      and created_by = (select auth.uid())
    )
    or exists (
      select 1 from public.opportunities
      where organization_id = accounts.organization_id
        and account_id = accounts.id
        and owner_id = (select auth.uid())
        and deleted_at is null
        and exists (
          select 1 from public.organization_members
          where organization_id = accounts.organization_id
            and user_id = (select auth.uid())
            and status = 'active'
        )
    )
  )
  with check (public.is_organization_member(organization_id));

drop policy if exists contacts_select on public.contacts;
drop policy if exists contacts_update on public.contacts;
create policy contacts_select on public.contacts
  for select using (
    exists (
      select 1 from public.organization_members
      where organization_id = contacts.organization_id
        and user_id = (select auth.uid())
        and status = 'active'
        and role in ('owner', 'admin', 'sales_manager', 'viewer')
    )
    or (
      exists (
        select 1 from public.organization_members
        where organization_id = contacts.organization_id
          and user_id = (select auth.uid())
          and status = 'active'
      )
      and created_by = (select auth.uid())
    )
    or exists (
      select 1 from public.opportunities
      where organization_id = contacts.organization_id
        and (contact_id = contacts.id or account_id = contacts.account_id)
        and owner_id = (select auth.uid())
        and deleted_at is null
        and exists (
          select 1 from public.organization_members
          where organization_id = contacts.organization_id
            and user_id = (select auth.uid())
            and status = 'active'
        )
    )
  );
create policy contacts_update on public.contacts
  for update
  using (
    exists (
      select 1 from public.organization_members
      where organization_id = contacts.organization_id
        and user_id = (select auth.uid())
        and status = 'active'
        and role in ('owner', 'admin', 'sales_manager')
    )
    or (
      exists (
        select 1 from public.organization_members
        where organization_id = contacts.organization_id
          and user_id = (select auth.uid())
          and status = 'active'
      )
      and created_by = (select auth.uid())
    )
    or exists (
      select 1 from public.opportunities
      where organization_id = contacts.organization_id
        and (contact_id = contacts.id or account_id = contacts.account_id)
        and owner_id = (select auth.uid())
        and deleted_at is null
        and exists (
          select 1 from public.organization_members
          where organization_id = contacts.organization_id
            and user_id = (select auth.uid())
            and status = 'active'
        )
    )
  )
  with check (public.is_organization_member(organization_id));
