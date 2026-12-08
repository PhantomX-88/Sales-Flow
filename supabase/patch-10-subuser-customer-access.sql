-- PATCH 10 — Restrict sales reps to customer records linked to their own deals

alter table public.accounts enable row level security;
alter table public.contacts enable row level security;

drop policy if exists accounts_select on public.accounts;
drop policy if exists accounts_insert on public.accounts;
drop policy if exists accounts_update on public.accounts;
drop policy if exists accounts_delete on public.accounts;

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

create policy accounts_insert on public.accounts
  for insert with check (public.is_organization_member(organization_id));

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

create policy accounts_delete on public.accounts
  for delete using (
    exists (
      select 1 from public.organization_members
      where organization_id = accounts.organization_id
        and user_id = (select auth.uid())
        and status = 'active'
        and role in ('owner', 'admin')
    )
  );

drop policy if exists contacts_select on public.contacts;
drop policy if exists contacts_insert on public.contacts;
drop policy if exists contacts_update on public.contacts;
drop policy if exists contacts_delete on public.contacts;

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

create policy contacts_insert on public.contacts
  for insert with check (public.is_organization_member(organization_id));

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

create policy contacts_delete on public.contacts
  for delete using (
    exists (
      select 1 from public.organization_members
      where organization_id = contacts.organization_id
        and user_id = (select auth.uid())
        and status = 'active'
        and role in ('owner', 'admin')
    )
  );
