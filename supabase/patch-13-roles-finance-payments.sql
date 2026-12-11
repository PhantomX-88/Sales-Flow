-- SalesFlow patch 13 — staff roles (finance) and invoice payments.
-- Apply after patch-04-invoices-payments-churn.sql.
-- Safe to run more than once.

-- ============================================================
-- 1. Staff roles: add finance (and keep the existing names valid)
-- ============================================================
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.organization_members'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%sales_rep%'
  loop
    execute format('alter table public.organization_members drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.organization_members
  add constraint organization_members_role_check
  check (role in ('owner', 'admin', 'finance', 'sales_rep', 'sales_manager', 'viewer'));

-- ============================================================
-- 2. Invitations may carry a staff role (never owner)
-- ============================================================
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.invitations'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%sales_rep%'
  loop
    execute format('alter table public.invitations drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.invitations
  add constraint invitations_role_check
  check (role in ('admin', 'finance', 'sales_rep'));

-- ============================================================
-- 3. Role helper used by policies and functions
-- ============================================================
create or replace function public.has_organization_role(
  target_organization_id uuid,
  allowed_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $func$
  select exists (
    select 1
    from public.organization_members
    where organization_id = target_organization_id
      and user_id = (select auth.uid())
      and status = 'active'
      and role = any(allowed_roles)
  );
$func$;

revoke all on function public.has_organization_role(uuid, text[]) from public, anon;
grant execute on function public.has_organization_role(uuid, text[]) to authenticated;

-- ============================================================
-- 4. Owner or admin can change a staff role
-- ============================================================
create or replace function public.set_member_role(
  target_organization_id uuid,
  target_user_id uuid,
  new_role text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  caller_id uuid := auth.uid();
  -- Never name this `current_role`: that is a SQL keyword and resolves to the
  -- caller's database role, not to the member row.
  previous_role text;
begin
  if caller_id is null then
    raise exception 'Not authenticated.';
  end if;
  if new_role not in ('admin', 'finance', 'sales_rep') then
    raise exception 'Choose a valid role.';
  end if;
  if not public.has_organization_role(target_organization_id, array['owner', 'admin']) then
    raise exception 'Only an active owner or admin can change roles.';
  end if;

  select role into previous_role
  from public.organization_members
  where organization_id = target_organization_id
    and user_id = target_user_id
  for update;

  if previous_role is null then
    raise exception 'That person is not a member of this organization.';
  end if;
  if previous_role = 'owner' then
    raise exception 'The owner role cannot be changed.';
  end if;
  if previous_role = new_role then
    return true;
  end if;

  update public.organization_members
  set role = new_role
  where organization_id = target_organization_id
    and user_id = target_user_id;

  insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, metadata)
  values (
    target_organization_id,
    caller_id,
    'member.role_changed',
    'organization_member',
    target_user_id,
    jsonb_build_object('from', previous_role, 'to', new_role)
  );

  return true;
end;
$func$;

revoke all on function public.set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;

-- ============================================================
-- 5. Owner or admin can deactivate staff (never an owner)
-- ============================================================
create or replace function public.set_member_status(
  target_organization_id uuid,
  target_user_id uuid,
  new_status text
)
returns void
language plpgsql
security definer
set search_path = public
as $func$
declare
  caller_id uuid := auth.uid();
  target record;
begin
  if caller_id is null then
    raise exception 'Not authenticated.';
  end if;
  if new_status not in ('active', 'inactive') then
    raise exception 'Status must be active or inactive.';
  end if;
  if not public.has_organization_role(target_organization_id, array['owner', 'admin']) then
    raise exception 'Only an active owner or admin can manage members.';
  end if;

  select role, status into target
  from public.organization_members
  where organization_id = target_organization_id
    and user_id = target_user_id
  for update;

  if not found then
    raise exception 'Member not found in this organization.';
  end if;

  if target.role = 'owner' and not public.has_organization_role(target_organization_id, array['owner']) then
    raise exception 'Only an owner can change an owner account.';
  end if;

  if new_status = 'inactive'
    and target.role = 'owner'
    and target.status = 'active'
    and not exists (
      select 1 from public.organization_members
      where organization_id = target_organization_id
        and user_id <> target_user_id
        and role = 'owner'
        and status = 'active'
    ) then
    raise exception 'An organization must always have at least one active owner.';
  end if;

  update public.organization_members
  set status = new_status
  where organization_id = target_organization_id
    and user_id = target_user_id;

  insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, metadata)
  values (
    target_organization_id,
    caller_id,
    case when new_status = 'active' then 'member.reactivated' else 'member.deactivated' end,
    'organization_member',
    target_user_id,
    jsonb_build_object('previous_status', target.status, 'role', target.role)
  );
end;
$func$;

revoke all on function public.set_member_status(uuid, uuid, text) from public, anon;
grant execute on function public.set_member_status(uuid, uuid, text) to authenticated;

-- ============================================================
-- 6. Finance can read the whole company book
-- ============================================================
drop policy if exists opportunities_manager_read on public.opportunities;
create policy opportunities_manager_read on public.opportunities
  for select using (public.has_organization_role(organization_id, array['admin', 'finance']));

drop policy if exists activities_manager_read on public.activities;
create policy activities_manager_read on public.activities
  for select using (public.has_organization_role(organization_id, array['admin', 'finance']));

drop policy if exists organization_members_manager_read on public.organization_members;
create policy organization_members_manager_read on public.organization_members
  for select using (public.has_organization_role(organization_id, array['admin', 'finance']));

-- Admins manage invitations from the Team page.
drop policy if exists invitations_manager_select on public.invitations;
create policy invitations_manager_select on public.invitations
  for select using (public.has_organization_role(organization_id, array['admin']));

-- ============================================================
-- 7. Invoice status: part paid and paid
-- ============================================================
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.invoices'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%pending_approval%'
  loop
    execute format('alter table public.invoices drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.invoices
  add constraint invoices_status_check
  check (status in ('pending_approval', 'approved', 'rejected', 'sent', 'part_paid', 'paid'));

alter table public.invoices
  add column if not exists amount_paid numeric(14,2) not null default 0,
  add column if not exists paid_at timestamptz;

-- ============================================================
-- 8. Payments recorded against an invoice
-- ============================================================
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0),
  paid_at date not null default current_date,
  method text not null default 'bank_transfer',
  reference text,
  note text,
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists payments_invoice_idx on public.payments (invoice_id, paid_at desc);
create index if not exists payments_org_date_idx on public.payments (organization_id, paid_at desc);

alter table public.payments enable row level security;

drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments
  for select using (
    public.is_organization_member(organization_id)
    and (
      public.has_organization_role(organization_id, array['owner', 'admin', 'finance'])
      or recorded_by = (select auth.uid())
      or exists (
        select 1
        from public.invoices i
        join public.opportunities o
          on o.id = i.opportunity_id and o.organization_id = i.organization_id
        where i.id = payments.invoice_id
          and (i.created_by = (select auth.uid()) or o.owner_id = (select auth.uid()))
      )
    )
  );

-- No insert policy on purpose: payments are written only by the guarded
-- function below, so a sales rep can never post a payment directly.
grant select on public.payments to authenticated;
revoke insert, update, delete on public.payments from authenticated;

-- ============================================================
-- 9. Invoices: finance reads all, owner/admin approve
-- ============================================================
drop policy if exists invoices_select on public.invoices;
create policy invoices_select on public.invoices
  for select using (
    public.is_organization_member(organization_id)
    and (
      public.has_organization_role(organization_id, array['owner', 'admin', 'finance'])
      or created_by = (select auth.uid())
      or exists (
        select 1 from public.opportunities o
        where o.id = opportunity_id and o.organization_id = invoices.organization_id
          and o.owner_id = (select auth.uid())
      )
    )
  );

drop policy if exists invoices_insert on public.invoices;
create policy invoices_insert on public.invoices
  for insert with check (
    public.is_organization_member(organization_id)
    and created_by = (select auth.uid())
    and (status = 'pending_approval' or public.has_organization_role(organization_id, array['owner', 'admin']))
    and (
      public.has_organization_role(organization_id, array['owner', 'admin'])
      or exists (
        select 1 from public.opportunities o
        where o.id = opportunity_id and o.organization_id = invoices.organization_id
          and o.owner_id = (select auth.uid())
      )
    )
  );

drop policy if exists invoices_owner_update on public.invoices;
create policy invoices_owner_update on public.invoices
  for update using (public.has_organization_role(organization_id, array['owner', 'admin']))
  with check (public.has_organization_role(organization_id, array['owner', 'admin']));

-- ============================================================
-- 10. Reps cannot move a deal to Closed Won directly
-- ============================================================
create or replace function public.guard_closed_won_stage()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
begin
  -- Covers both paths: a stage move and an insert (for example a CSV import).
  if new.stage = 'Closed Won' then
    if tg_op = 'INSERT'
      or (tg_op = 'UPDATE' and old.stage is distinct from 'Closed Won') then
      if not public.has_organization_role(new.organization_id, array['owner', 'admin', 'finance']) then
        raise exception 'Only finance can close a deal as won after a payment.';
      end if;
    end if;
  end if;
  return new;
end;
$func$;

drop trigger if exists opportunities_closed_won_guard on public.opportunities;
create trigger opportunities_closed_won_guard
  before insert or update on public.opportunities
  for each row execute function public.guard_closed_won_stage();

-- ============================================================
-- 11. Record a payment and close the deal as won
-- ============================================================
create or replace function public.record_invoice_payment(
  p_invoice_id uuid,
  p_amount numeric,
  p_paid_at date default null,
  p_method text default 'bank_transfer',
  p_reference text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_invoice public.invoices%rowtype;
  v_paid numeric(14,2);
  v_balance numeric(14,2);
  v_status text;
  v_date date;
  v_deal_value numeric(14,2);
begin
  if auth.uid() is null then
    raise exception 'Sign in to record a payment.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter a payment amount above zero.';
  end if;

  select * into v_invoice
  from public.invoices
  where id = p_invoice_id
  for update;

  if not found then
    raise exception 'Invoice not found.';
  end if;

  if not public.has_organization_role(v_invoice.organization_id, array['owner', 'admin', 'finance']) then
    raise exception 'Only finance, an admin or the owner can record a payment.';
  end if;

  if v_invoice.status in ('pending_approval', 'rejected') then
    raise exception 'Approve the invoice before you record a payment.';
  end if;

  -- The payment rows are the source of truth, not the cached invoice column.
  select coalesce(sum(amount), 0) into v_paid
  from public.payments
  where invoice_id = v_invoice.id;

  if v_paid + p_amount > v_invoice.total_amount then
    raise exception 'The payment is more than the invoice balance.';
  end if;

  v_date := coalesce(p_paid_at, current_date);

  insert into public.payments (
    organization_id, invoice_id, amount, paid_at, method, reference, note, recorded_by
  )
  values (
    v_invoice.organization_id,
    v_invoice.id,
    p_amount,
    v_date,
    coalesce(nullif(p_method, ''), 'bank_transfer'),
    nullif(p_reference, ''),
    nullif(p_note, ''),
    auth.uid()
  );

  select coalesce(sum(amount), 0) into v_paid
  from public.payments
  where invoice_id = v_invoice.id;

  v_balance := v_invoice.total_amount - v_paid;
  v_status := case when v_balance <= 0 then 'paid' else 'part_paid' end;

  update public.invoices
  set amount_paid = v_paid,
      status = v_status,
      paid_at = case when v_balance <= 0 then now() else paid_at end
  where id = v_invoice.id;

  select value into v_deal_value
  from public.opportunities
  where id = v_invoice.opportunity_id
    and organization_id = v_invoice.organization_id;

  update public.opportunities
  set stage = 'Closed Won',
      probability = 100,
      closed_date = coalesce(closed_date, v_date),
      amount_paid = least(v_paid, coalesce(v_deal_value, v_paid)),
      last_activity = 'Just now'
  where id = v_invoice.opportunity_id
    and organization_id = v_invoice.organization_id;

  insert into public.activities (
    organization_id, opportunity_id, type, text, created_by
  )
  values (
    v_invoice.organization_id,
    v_invoice.opportunity_id,
    'won',
    'Payment of ' || p_amount::text || ' recorded on invoice ' || v_invoice.invoice_number
      || '. Balance due: ' || v_balance::text || '.',
    auth.uid()
  );

  return jsonb_build_object(
    'invoice_id', v_invoice.id,
    'amount_paid', v_paid,
    'balance', v_balance,
    'status', v_status
  );
end;
$func$;

revoke all on function public.record_invoice_payment(uuid, numeric, date, text, text, text) from public, anon;
grant execute on function public.record_invoice_payment(uuid, numeric, date, text, text, text) to authenticated;

-- ============================================================
-- 12. Admins can open the churn overview too
-- ============================================================
drop policy if exists churn_records_manager_select on public.churn_records;
create policy churn_records_manager_select on public.churn_records
  for select using (public.has_organization_role(organization_id, array['admin']));

drop policy if exists churn_records_manager_update on public.churn_records;
create policy churn_records_manager_update on public.churn_records
  for update using (public.has_organization_role(organization_id, array['admin']))
  with check (public.has_organization_role(organization_id, array['admin']));

-- ============================================================
-- 13. Payment terms on an invoice
-- ============================================================
alter table public.invoices
  add column if not exists payment_terms text not null default 'net_30';

do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.invoices'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%due_on_receipt%'
  loop
    execute format('alter table public.invoices drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.invoices
  add constraint invoices_payment_terms_check
  check (payment_terms in ('due_on_receipt', 'net_15', 'net_30', 'net_60', 'installments'));

-- ============================================================
-- 14. Installment plan rows for one invoice
-- ============================================================
create table if not exists public.invoice_installments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  sequence int not null check (sequence > 0),
  due_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  unique (invoice_id, sequence)
);

create index if not exists invoice_installments_invoice_idx
  on public.invoice_installments (invoice_id, sequence);

-- One invoice, one plan: the function replaces rows, never adds them twice.
alter table public.invoice_installments enable row level security;

drop policy if exists invoice_installments_select on public.invoice_installments;
create policy invoice_installments_select on public.invoice_installments
  for select using (
    public.is_organization_member(organization_id)
    and (
      public.has_organization_role(organization_id, array['owner', 'admin', 'finance'])
      or exists (
        select 1 from public.invoices i
        join public.opportunities o
          on o.id = i.opportunity_id and o.organization_id = i.organization_id
        where i.id = invoice_installments.invoice_id
          and (i.created_by = (select auth.uid()) or o.owner_id = (select auth.uid()))
      )
    )
  );

-- Plans are written only by the guarded function below.
grant select on public.invoice_installments to authenticated;
revoke insert, update, delete on public.invoice_installments from authenticated;

-- ============================================================
-- 15. Set terms and build the installment plan
-- ============================================================
create or replace function public.set_invoice_payment_terms(
  p_invoice_id uuid,
  p_terms text,
  p_first_due date default null,
  p_count int default 1
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_invoice public.invoices%rowtype;
  v_balance numeric(14,2);
  v_parts int;
  v_due date;
  v_base numeric(14,2);
  v_amount numeric(14,2);
  v_rows jsonb := '[]'::jsonb;
  i int;
begin
  if auth.uid() is null then
    raise exception 'Sign in to change payment terms.';
  end if;
  if p_terms not in ('due_on_receipt', 'net_15', 'net_30', 'net_60', 'installments') then
    raise exception 'Choose a valid payment term.';
  end if;

  select * into v_invoice
  from public.invoices
  where id = p_invoice_id
  for update;

  if not found then
    raise exception 'Invoice not found.';
  end if;

  if not public.has_organization_role(v_invoice.organization_id, array['owner', 'admin', 'finance']) then
    raise exception 'Only finance, an admin or the owner can set payment terms.';
  end if;

  if v_invoice.status in ('pending_approval', 'rejected') then
    raise exception 'Approve the invoice before you set payment terms.';
  end if;

  v_balance := v_invoice.total_amount - coalesce(v_invoice.amount_paid, 0);
  if v_balance <= 0 then
    raise exception 'This invoice is already settled.';
  end if;

  v_due := coalesce(p_first_due, v_invoice.due_date, current_date);
  -- Never plan more parts than there are cents: that would make a zero row.
  v_parts := case
    when p_terms = 'installments' then
      greatest(1, least(coalesce(p_count, 1), 24, floor(v_balance * 100)::int))
    else 1
  end;

  delete from public.invoice_installments where invoice_id = v_invoice.id;

  if p_terms = 'installments' then
    v_base := round(v_balance / v_parts, 2);
    for i in 1..v_parts loop
      v_amount := case when i = v_parts then v_balance - v_base * (v_parts - 1) else v_base end;
      insert into public.invoice_installments (
        organization_id, invoice_id, sequence, due_date, amount
      )
      values (
        v_invoice.organization_id,
        v_invoice.id,
        i,
        (v_due + make_interval(months => i - 1))::date,
        v_amount
      );
      v_rows := v_rows || jsonb_build_object(
        'sequence', i,
        'due_date', (v_due + make_interval(months => i - 1))::date,
        'amount', v_amount
      );
    end loop;
  end if;

  update public.invoices
  set payment_terms = p_terms,
      due_date = v_due
  where id = v_invoice.id;

  return jsonb_build_object(
    'invoice_id', v_invoice.id,
    'terms', p_terms,
    'due_date', v_due,
    'installments', v_rows
  );
end;
$func$;

revoke all on function public.set_invoice_payment_terms(uuid, text, date, int) from public, anon;
grant execute on function public.set_invoice_payment_terms(uuid, text, date, int) to authenticated;

notify pgrst, 'reload schema';
