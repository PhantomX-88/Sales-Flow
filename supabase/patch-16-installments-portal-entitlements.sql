-- SalesFlow v2 foundations: installments, client portals, approval settings,
-- plan entitlements, webhook keys, and digest idempotency.
-- Apply after patch-15-security-perf-hardening.sql.
-- Safe to run more than once.

-- ============================================================
-- 1. Organization-scoped configuration and entitlements
-- ============================================================
create table if not exists public.organization_approval_rules (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  require_approval_above_amount numeric(14,2),
  require_approval_above_discount_pct numeric(5,2),
  max_installments_without_approval integer not null default 3,
  auto_approve_below_threshold boolean not null default false,
  payment_instructions jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint organization_approval_amount_check
    check (require_approval_above_amount is null or require_approval_above_amount >= 0),
  constraint organization_approval_discount_check
    check (require_approval_above_discount_pct is null or
      require_approval_above_discount_pct between 0 and 100),
  constraint organization_approval_installments_check
    check (max_installments_without_approval between 1 and 24),
  constraint organization_approval_instructions_object_check
    check (jsonb_typeof(payment_instructions) = 'object')
);

create table if not exists public.subscriptions (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  plan_tier text not null default 'starter'
    check (plan_tier in ('starter', 'growth', 'scale')),
  status text not null default 'trialing'
    check (status in ('trialing', 'active', 'past_due', 'canceled', 'incomplete')),
  seat_limit integer not null default 2 check (seat_limit > 0),
  portal_enabled boolean not null default true,
  white_label_portal boolean not null default false,
  webhook_ingest_enabled boolean not null default false,
  collections_digest_enabled boolean not null default false,
  stripe_customer_id text,
  stripe_subscription_id text,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;
drop policy if exists subscriptions_owner_read on public.subscriptions;
create policy subscriptions_owner_read on public.subscriptions
  for select using (
    public.has_organization_role(organization_id, array['owner', 'admin'])
  );
revoke all on public.subscriptions from public, anon, authenticated;
grant select on public.subscriptions to authenticated;

alter table public.organization_approval_rules enable row level security;
drop policy if exists organization_approval_rules_read on public.organization_approval_rules;
drop policy if exists organization_approval_rules_owner_insert on public.organization_approval_rules;
drop policy if exists organization_approval_rules_owner_update on public.organization_approval_rules;
drop policy if exists organization_approval_rules_owner_delete on public.organization_approval_rules;
create policy organization_approval_rules_read on public.organization_approval_rules
  for select using (
    public.has_organization_role(organization_id, array['owner', 'admin', 'finance', 'viewer'])
  );
create policy organization_approval_rules_owner_insert on public.organization_approval_rules
  for insert with check (
    public.has_organization_role(organization_id, array['owner', 'admin'])
  );
create policy organization_approval_rules_owner_update on public.organization_approval_rules
  for update using (
    public.has_organization_role(organization_id, array['owner', 'admin'])
  ) with check (
    public.has_organization_role(organization_id, array['owner', 'admin'])
  );
create policy organization_approval_rules_owner_delete on public.organization_approval_rules
  for delete using (
    public.has_organization_role(organization_id, array['owner', 'admin'])
  );
revoke all on public.organization_approval_rules from public, anon, authenticated;
grant select, insert, update, delete on public.organization_approval_rules to authenticated;

insert into public.subscriptions (organization_id)
select o.id from public.organizations o
on conflict (organization_id) do nothing;

insert into public.organization_approval_rules (organization_id)
select o.id from public.organizations o
on conflict (organization_id) do nothing;

create or replace function public.create_default_organization_entitlements()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
begin
  insert into public.subscriptions (organization_id)
  values (new.id)
  on conflict (organization_id) do nothing;
  insert into public.organization_approval_rules (organization_id)
  values (new.id)
  on conflict (organization_id) do nothing;
  return new;
end;
$func$;
revoke all on function public.create_default_organization_entitlements() from public, anon, authenticated;

drop trigger if exists organizations_default_entitlements on public.organizations;
create trigger organizations_default_entitlements
  after insert on public.organizations
  for each row execute function public.create_default_organization_entitlements();

do $func$
declare c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.invitations'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%sales_rep%'
  loop
    execute format('alter table public.invitations drop constraint %I', c.conname);
  end loop;
end;
$func$;

alter table public.invitations
  add constraint invitations_role_check
  check (role in ('admin', 'finance', 'sales_rep', 'viewer'));

create or replace function public.enforce_organization_seat_limit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_limit integer;
  v_active integer;
begin
  if new.status <> 'active' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'active' then
    return new;
  end if;

  select seat_limit into v_limit
  from public.subscriptions
  where organization_id = new.organization_id
  for update;
  if not found then
    v_limit := 2;
  end if;

  select count(*) into v_active
  from public.organization_members
  where organization_id = new.organization_id
    and status = 'active'
    and user_id <> new.user_id;
  if v_active >= v_limit then
    raise exception 'This organization has reached its active member limit (%).', v_limit;
  end if;
  return new;
end;
$func$;
revoke all on function public.enforce_organization_seat_limit() from public, anon, authenticated;

drop trigger if exists organization_members_seat_limit on public.organization_members;
create trigger organization_members_seat_limit
  before insert or update of status on public.organization_members
  for each row execute function public.enforce_organization_seat_limit();

create or replace function public.enforce_invitation_entitlements()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_subscription public.subscriptions%rowtype;
  v_reserved integer;
begin
  if new.status <> 'pending' then return new; end if;

  select * into v_subscription
  from public.subscriptions
  where organization_id = new.organization_id
  for update;
  if not found then
    raise exception 'Subscription settings are missing for this organization.';
  end if;
  if new.role = 'viewer' and v_subscription.plan_tier <> 'scale' then
    raise exception 'Finance viewer invitations are available on the Scale plan.';
  end if;

  select
    (select count(*) from public.organization_members m
      where m.organization_id = new.organization_id and m.status = 'active')
    + (select count(*) from public.invitations i
      where i.organization_id = new.organization_id and i.status = 'pending'
        and i.id is distinct from new.id)
  into v_reserved;
  if v_reserved >= v_subscription.seat_limit then
    raise exception 'This organization has reached its seat limit (%).', v_subscription.seat_limit;
  end if;
  return new;
end;
$func$;
revoke all on function public.enforce_invitation_entitlements() from public, anon, authenticated;

drop trigger if exists invitations_entitlement_guard on public.invitations;
create trigger invitations_entitlement_guard
  before insert or update of status, role on public.invitations
  for each row execute function public.enforce_invitation_entitlements();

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
  v_previous_role text;
  v_plan_tier text;
begin
  if auth.uid() is null then raise exception 'Not authenticated.'; end if;
  if new_role is null or new_role not in ('admin', 'finance', 'sales_rep', 'viewer') then
    raise exception 'Choose a valid role.';
  end if;
  if not public.has_organization_role(target_organization_id, array['owner', 'admin']) then
    raise exception 'Only an active owner or admin can change roles.';
  end if;

  select role into v_previous_role
  from public.organization_members
  where organization_id = target_organization_id and user_id = target_user_id
  for update;
  if v_previous_role is null then
    raise exception 'That person is not a member of this organization.';
  end if;
  if v_previous_role = 'owner' then raise exception 'The owner role cannot be changed.'; end if;
  if v_previous_role = new_role then return true; end if;

  if new_role = 'viewer' then
    select plan_tier into v_plan_tier
    from public.subscriptions
    where organization_id = target_organization_id
    for update;
    if v_plan_tier is distinct from 'scale' then
      raise exception 'Finance viewer access is available on the Scale plan.';
    end if;
  end if;

  update public.organization_members
  set role = new_role
  where organization_id = target_organization_id and user_id = target_user_id;

  insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, metadata)
  values (
    target_organization_id, auth.uid(), 'member.role_changed',
    'organization_member', target_user_id,
    jsonb_build_object('from', v_previous_role, 'to', new_role)
  );
  return true;
end;
$func$;

revoke all on function public.set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;

create or replace function public.enforce_starter_invoice_limit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_tier text;
  v_active_deals integer;
begin
  select plan_tier into v_tier
  from public.subscriptions
  where organization_id = new.organization_id
  for update;
  if v_tier is distinct from 'starter' then return new; end if;

  select count(distinct opportunity_id) into v_active_deals
  from public.invoices
  where organization_id = new.organization_id
    and status <> 'rejected'
    and total_amount > coalesce(amount_paid, 0)
    and opportunity_id <> new.opportunity_id;
  if v_active_deals >= 15 then
    raise exception 'The Starter plan supports up to 15 active invoiced deals.';
  end if;
  return new;
end;
$func$;
revoke all on function public.enforce_starter_invoice_limit() from public, anon, authenticated;

drop trigger if exists invoices_starter_deal_limit on public.invoices;
create trigger invoices_starter_deal_limit
  before insert on public.invoices
  for each row execute function public.enforce_starter_invoice_limit();

alter table public.invoices
  add column if not exists discount_pct numeric(5,2) not null default 0,
  add column if not exists installment_count integer not null default 1,
  add column if not exists approval_reason text;

do $func$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.invoices'::regclass
      and conname = 'invoices_discount_pct_check'
  ) then
    alter table public.invoices
      add constraint invoices_discount_pct_check check (discount_pct between 0 and 100);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.invoices'::regclass
      and conname = 'invoices_installment_count_check'
  ) then
    alter table public.invoices
      add constraint invoices_installment_count_check check (installment_count between 1 and 24);
  end if;
end;
$func$;

alter table public.opportunity_history
  add column if not exists event_type text not null default 'reassignment';

do $func$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.opportunity_history'::regclass
      and conname = 'opportunity_history_event_type_check'
  ) then
    alter table public.opportunity_history
      add constraint opportunity_history_event_type_check
      check (event_type in ('reassignment', 'invoice_approved', 'invoice_rejected'));
  end if;
end;
$func$;

create or replace function public.guard_invoice_approval()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_rules public.organization_approval_rules%rowtype;
  v_requires_approval boolean;
begin
  if tg_op = 'INSERT' then
    if new.status in ('approved', 'rejected')
      and not public.has_organization_role(new.organization_id, array['owner', 'admin']) then
      raise exception 'Only an owner or admin can directly approve or reject an invoice.';
    end if;
    if new.status = 'approved' then
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
      new.approval_reason := coalesce(
        nullif(btrim(new.approval_reason), ''),
        'Approved by an owner or admin when the invoice was created.'
      );
    elsif new.status = 'rejected' then
      if length(btrim(coalesce(new.approval_reason, ''))) < 3 then
        raise exception 'Enter a rejection reason of at least 3 characters.';
      end if;
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
    end if;

    if new.status = 'pending_approval' then
      select * into v_rules
      from public.organization_approval_rules
      where organization_id = new.organization_id;
      v_requires_approval :=
        (v_rules.require_approval_above_amount is not null
          and new.total_amount > v_rules.require_approval_above_amount)
        or (v_rules.require_approval_above_discount_pct is not null
          and new.discount_pct > v_rules.require_approval_above_discount_pct)
        or new.installment_count > coalesce(v_rules.max_installments_without_approval, 3);

      if coalesce(v_rules.auto_approve_below_threshold, false)
        and not coalesce(v_requires_approval, false) then
        new.status := 'approved';
        new.reviewed_by := null;
        new.reviewed_at := now();
        new.approval_reason := 'Auto-approved below configured approval thresholds.';
      end if;
    end if;
    return new;
  end if;

  if old.status = 'pending_approval'
    and new.status in ('approved', 'rejected')
    and new.status is distinct from old.status then
    if not public.has_organization_role(new.organization_id, array['owner', 'admin']) then
      raise exception 'Only an owner or admin can approve or reject an invoice.';
    end if;
    if length(btrim(coalesce(new.approval_reason, ''))) < 3 then
      raise exception 'Enter an approval or rejection reason of at least 3 characters.';
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  return new;
end;
$func$;
revoke all on function public.guard_invoice_approval() from public, anon, authenticated;

drop trigger if exists invoices_approval_guard on public.invoices;
create trigger invoices_approval_guard
  before insert or update of status on public.invoices
  for each row execute function public.guard_invoice_approval();

create or replace function public.log_invoice_approval_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_decision text;
  v_actor uuid;
begin
  if new.status not in ('approved', 'rejected') then return new; end if;
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then return new; end if;
  if tg_op = 'INSERT' and new.status = 'pending_approval' then return new; end if;

  v_decision := case when new.status = 'approved' then 'approved' else 'rejected' end;
  v_actor := coalesce(new.reviewed_by, new.created_by);

  insert into public.audit_log (
    organization_id, actor_id, action, entity, entity_id, metadata
  )
  values (
    new.organization_id, v_actor, 'invoice.' || v_decision,
    'invoice', new.id,
    jsonb_build_object(
      'opportunity_id', new.opportunity_id,
      'invoice_number', new.invoice_number,
      'reason', new.approval_reason,
      'amount', new.total_amount,
      'discount_pct', new.discount_pct,
      'installment_count', new.installment_count
    )
  );

  insert into public.opportunity_history (
    organization_id, opportunity_id, actor_id, note, event_type
  )
  values (
    new.organization_id, new.opportunity_id, v_actor,
    'Invoice ' || new.invoice_number || ' ' || v_decision || ': '
      || coalesce(new.approval_reason, 'Auto-approved below configured thresholds.'),
    case when new.status = 'approved' then 'invoice_approved' else 'invoice_rejected' end
  );
  return new;
end;
$func$;
revoke all on function public.log_invoice_approval_event() from public, anon, authenticated;

drop trigger if exists invoices_approval_audit on public.invoices;
create trigger invoices_approval_audit
  after insert or update of status on public.invoices
  for each row execute function public.log_invoice_approval_event();

create or replace function public.review_invoice(
  p_invoice_id uuid,
  p_decision text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_invoice public.invoices%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if auth.uid() is null then raise exception 'Sign in to review an invoice.'; end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Choose approve or reject.';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'Enter a reason of 3 to 500 characters.';
  end if;

  select * into v_invoice
  from public.invoices
  where id = p_invoice_id
  for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if not public.has_organization_role(v_invoice.organization_id, array['owner', 'admin']) then
    raise exception 'Only an owner or admin can review invoices.';
  end if;
  if v_invoice.status <> 'pending_approval' then
    raise exception 'Only pending invoices can be reviewed.';
  end if;

  update public.invoices
  set status = p_decision, approval_reason = v_reason
  where id = v_invoice.id;

  return jsonb_build_object(
    'invoice_id', v_invoice.id,
    'status', p_decision,
    'reviewed_at', now()
  );
end;
$func$;

revoke all on function public.review_invoice(uuid, text, text) from public, anon;
grant execute on function public.review_invoice(uuid, text, text) to authenticated;

-- ============================================================
-- 2. First-class installment rows
-- ============================================================
create unique index if not exists invoices_org_id_uidx
  on public.invoices (organization_id, id);
create unique index if not exists invoices_org_opportunity_id_uidx
  on public.invoices (organization_id, opportunity_id, id);

create table if not exists public.payment_installments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  opportunity_id uuid not null,
  invoice_id uuid not null,
  installment_number integer not null check (installment_number > 0),
  label text not null check (char_length(btrim(label)) between 1 and 120),
  amount_due numeric(14,2) not null check (amount_due > 0),
  amount_paid numeric(14,2) not null default 0
    check (amount_paid >= 0 and amount_paid <= amount_due),
  due_date date not null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'due_soon', 'overdue', 'partial', 'paid', 'waived')),
  paid_at timestamptz,
  payment_method text,
  payment_reference text,
  client_marked_paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_installments_org_opportunity_fkey
    foreign key (organization_id, opportunity_id)
    references public.opportunities (organization_id, id) on delete cascade,
  constraint payment_installments_org_invoice_fkey
    foreign key (organization_id, invoice_id)
    references public.invoices (organization_id, id) on delete cascade,
  constraint payment_installments_org_opportunity_invoice_fkey
    foreign key (organization_id, opportunity_id, invoice_id)
    references public.invoices (organization_id, opportunity_id, id) on delete cascade,
  constraint payment_installments_invoice_number_unique
    unique (invoice_id, installment_number),
  constraint payment_installments_org_invoice_id_unique
    unique (organization_id, invoice_id, id)
);

create index if not exists payment_installments_org_status_due_idx
  on public.payment_installments (organization_id, status, due_date);
create index if not exists payment_installments_opportunity_idx
  on public.payment_installments (opportunity_id, due_date);

alter table public.payments
  add column if not exists installment_id uuid;

do $func$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.payments'::regclass
      and conname = 'payments_org_invoice_installment_fkey'
  ) then
    alter table public.payments
      add constraint payments_org_invoice_installment_fkey
      foreign key (organization_id, invoice_id, installment_id)
      references public.payment_installments (organization_id, invoice_id, id);
  end if;
end;
$func$;

create index if not exists payments_installment_idx
  on public.payments (installment_id, paid_at desc)
  where installment_id is not null;

create or replace function public.guard_installment_payment_allocation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
begin
  if new.installment_id is null and exists (
    select 1 from public.payment_installments
    where invoice_id = new.invoice_id
      and organization_id = new.organization_id
  ) then
    raise exception 'Record this receipt against a scheduled installment.';
  end if;
  return new;
end;
$func$;
revoke all on function public.guard_installment_payment_allocation() from public, anon, authenticated;

drop trigger if exists payments_installment_allocation_guard on public.payments;
create trigger payments_installment_allocation_guard
  before insert on public.payments
  for each row execute function public.guard_installment_payment_allocation();

create or replace function public.sync_installment_after_payment_void()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_paid numeric(14,2);
  v_method text;
  v_reference text;
begin
  if old.voided_at is not null or new.voided_at is null or new.installment_id is null then
    return new;
  end if;

  select coalesce(sum(amount), 0) into v_paid
  from public.payments
  where installment_id = new.installment_id and voided_at is null;
  select method, reference into v_method, v_reference
  from public.payments
  where installment_id = new.installment_id and voided_at is null
  order by paid_at desc, created_at desc
  limit 1;

  update public.payment_installments
  set amount_paid = v_paid,
      status = case
        when v_paid >= amount_due then 'paid'
        when v_paid > 0 then 'partial'
        when due_date < current_date then 'overdue'
        when due_date <= current_date + 3 then 'due_soon'
        else 'scheduled'
      end,
      paid_at = case when v_paid >= amount_due then paid_at else null end,
      payment_method = v_method,
      payment_reference = v_reference,
      updated_at = now()
  where id = new.installment_id
    and organization_id = new.organization_id
    and invoice_id = new.invoice_id;
  return new;
end;
$func$;
revoke all on function public.sync_installment_after_payment_void() from public, anon, authenticated;

drop trigger if exists payments_sync_installment_after_void on public.payments;
create trigger payments_sync_installment_after_void
  after update of voided_at on public.payments
  for each row execute function public.sync_installment_after_payment_void();

alter table public.payment_installments enable row level security;
drop policy if exists payment_installments_select on public.payment_installments;
drop policy if exists payment_installments_owner_manage on public.payment_installments;
drop policy if exists payment_installments_read on public.payment_installments;
drop policy if exists payment_installments_owner_insert on public.payment_installments;
drop policy if exists payment_installments_owner_update on public.payment_installments;
drop policy if exists payment_installments_owner_delete on public.payment_installments;

create policy payment_installments_read on public.payment_installments
  for select using (
    public.has_organization_role(organization_id, array['owner', 'admin', 'finance', 'viewer'])
    or (
      public.has_organization_role(organization_id, array['sales_rep'])
      and exists (
        select 1 from public.opportunities o
        where o.id = payment_installments.opportunity_id
          and o.organization_id = payment_installments.organization_id
          and o.owner_id = (select auth.uid())
      )
    )
  );

create policy payment_installments_owner_insert on public.payment_installments
  for insert with check (
    public.has_organization_role(organization_id, array['owner', 'admin', 'finance'])
  );
create policy payment_installments_owner_update on public.payment_installments
  for update using (
    public.has_organization_role(organization_id, array['owner', 'admin', 'finance'])
  ) with check (
    public.has_organization_role(organization_id, array['owner', 'admin', 'finance'])
  );
create policy payment_installments_owner_delete on public.payment_installments
  for delete using (
    public.has_organization_role(organization_id, array['owner', 'admin', 'finance'])
  );

grant select, insert, update, delete on public.payment_installments to authenticated;

-- ============================================================
-- 3. Guarded schedule generation and cash receipt recording
-- ============================================================
create or replace function public.generate_payment_installments(
  p_invoice_id uuid,
  p_count integer,
  p_cadence text,
  p_first_due date,
  p_custom_amounts numeric[] default null,
  p_custom_due_dates date[] default null,
  p_custom_labels text[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_invoice public.invoices%rowtype;
  v_balance numeric(14,2);
  v_total_cents bigint;
  v_parts integer;
  v_base_cents bigint;
  v_cents bigint;
  v_amount numeric(14,2);
  v_due date;
  v_existing_paid boolean;
  v_max_installments integer;
  i integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in to generate an installment schedule.';
  end if;
  if p_cadence is null
    or p_cadence not in ('weekly', 'biweekly', 'monthly', 'quarterly', 'custom') then
    raise exception 'Choose a valid installment cadence.';
  end if;
  if p_first_due is null then
    raise exception 'Choose the first installment due date.';
  end if;

  select * into v_invoice
  from public.invoices
  where id = p_invoice_id
  for update;
  if not found then
    raise exception 'Invoice not found.';
  end if;
  if not public.has_organization_role(
    v_invoice.organization_id, array['owner', 'admin', 'finance']
  ) then
    raise exception 'Only finance, an admin or the owner can change an installment schedule.';
  end if;
  if v_invoice.status in ('pending_approval', 'rejected') then
    raise exception 'Approve the invoice before creating its installment schedule.';
  end if;

  v_balance := v_invoice.total_amount - coalesce(v_invoice.amount_paid, 0);
  v_total_cents := round(v_balance * 100)::bigint;
  if v_total_cents < 1 then
    raise exception 'This invoice has no remaining balance to schedule.';
  end if;

  select exists (
    select 1 from public.payment_installments
    where invoice_id = v_invoice.id
      and (amount_paid > 0 or client_marked_paid_at is not null)
  ) into v_existing_paid;
  if v_existing_paid then
    raise exception 'A schedule with a recorded payment or client confirmation cannot be replaced.';
  end if;

  if p_cadence = 'custom' then
    if p_custom_amounts is null
      or p_custom_due_dates is null
      or cardinality(p_custom_amounts) < 1
      or cardinality(p_custom_amounts) > 24
      or cardinality(p_custom_amounts) <> cardinality(p_custom_due_dates)
      or (p_custom_labels is not null
        and cardinality(p_custom_labels) <> cardinality(p_custom_amounts)) then
      raise exception 'Provide matching amounts, due dates and optional labels for 1 to 24 milestones.';
    end if;
    if exists (
      select 1 from unnest(p_custom_amounts) amount
      where amount is null or amount <= 0
    ) then
      raise exception 'Each custom milestone must be greater than zero.';
    end if;
    if exists (
      select 1 from unnest(p_custom_due_dates) due_date
      where due_date is null
    ) then
      raise exception 'Each custom milestone needs a due date.';
    end if;
    if round((select sum(amount) from unnest(p_custom_amounts) amount) * 100)::bigint
      <> v_total_cents then
      raise exception 'Custom milestone amounts must equal the invoice balance.';
    end if;
    v_parts := cardinality(p_custom_amounts);
  else
    if p_count is null or p_count < 1 or p_count > 24 then
      raise exception 'Choose between 1 and 24 installments.';
    end if;
    v_parts := least(p_count::bigint, v_total_cents)::integer;
    v_base_cents := v_total_cents / v_parts;
  end if;

  select max_installments_without_approval into v_max_installments
  from public.organization_approval_rules
  where organization_id = v_invoice.organization_id;
  if v_parts > coalesce(v_max_installments, 3)
    and not public.has_organization_role(
      v_invoice.organization_id, array['owner', 'admin']
    ) then
    raise exception 'An owner or admin must approve schedules above the organization installment limit.';
  end if;

  delete from public.payment_installments where invoice_id = v_invoice.id;

  for i in 1..v_parts loop
    if p_cadence = 'custom' then
      v_cents := round(p_custom_amounts[i] * 100)::bigint;
      v_due := p_custom_due_dates[i];
    else
      v_cents := case
        when i = v_parts then v_total_cents - v_base_cents * (v_parts - 1)
        else v_base_cents
      end;
      v_due := case p_cadence
        when 'weekly' then p_first_due + ((i - 1) * 7)
        when 'biweekly' then p_first_due + ((i - 1) * 14)
        when 'quarterly' then (p_first_due + make_interval(months => (i - 1) * 3))::date
        else (p_first_due + make_interval(months => i - 1))::date
      end;
    end if;
    v_amount := v_cents::numeric / 100;

    insert into public.payment_installments (
      organization_id, opportunity_id, invoice_id, installment_number,
      label, amount_due, due_date, status
    )
    values (
      v_invoice.organization_id,
      v_invoice.opportunity_id,
      v_invoice.id,
      i,
      case
        when p_cadence = 'custom' and p_custom_labels is not null
          and nullif(btrim(p_custom_labels[i]), '') is not null
          then left(btrim(p_custom_labels[i]), 120)
        when p_cadence = 'custom' then 'Milestone ' || i::text
        else 'Installment ' || i::text || ' of ' || v_parts::text
      end,
      v_amount,
      v_due,
      case
        when v_due < current_date then 'overdue'
        when v_due <= current_date + 3 then 'due_soon'
        else 'scheduled'
      end
    );
  end loop;

  update public.invoices
  set installment_count = v_parts
  where id = v_invoice.id;

  insert into public.audit_log (
    organization_id, actor_id, action, entity, entity_id, metadata
  )
  values (
    v_invoice.organization_id, auth.uid(), 'installment.schedule_generated',
    'invoice', v_invoice.id,
    jsonb_build_object('cadence', p_cadence, 'count', v_parts, 'balance', v_balance)
  );

  return jsonb_build_object(
    'invoice_id', v_invoice.id,
    'cadence', p_cadence,
    'installments', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'installment_number', installment_number,
        'label', label,
        'amount_due', amount_due,
        'due_date', due_date,
        'status', status
      ) order by installment_number), '[]'::jsonb)
      from public.payment_installments where invoice_id = v_invoice.id
    )
  );
end;
$func$;

revoke all on function public.generate_payment_installments(uuid, integer, text, date, numeric[], date[], text[]) from public, anon;
grant execute on function public.generate_payment_installments(uuid, integer, text, date, numeric[], date[], text[]) to authenticated;

create or replace function public.record_installment_payment(
  p_installment_id uuid,
  p_amount numeric,
  p_method text default 'bank_transfer',
  p_reference text default null,
  p_paid_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_installment public.payment_installments%rowtype;
  v_invoice public.invoices%rowtype;
  v_installment_paid numeric(14,2);
  v_invoice_paid numeric(14,2);
  v_invoice_balance numeric(14,2);
  v_deal_paid numeric(14,2);
  v_status text;
  v_method text := coalesce(nullif(btrim(p_method), ''), 'bank_transfer');
  v_reference text := nullif(btrim(p_reference), '');
  v_paid_at timestamptz := coalesce(p_paid_at, now());
begin
  if auth.uid() is null then
    raise exception 'Sign in to record an installment payment.';
  end if;
  if p_amount is null or p_amount <= 0 or round(p_amount, 2) <> p_amount then
    raise exception 'Enter a positive payment amount with no more than two decimal places.';
  end if;
  if length(v_method) > 80 or (v_reference is not null and length(v_reference) > 240) then
    raise exception 'Payment method or reference is too long.';
  end if;

  select * into v_installment
  from public.payment_installments
  where id = p_installment_id
  for update;
  if not found then
    raise exception 'Installment not found.';
  end if;
  if not public.has_organization_role(
    v_installment.organization_id, array['owner', 'admin', 'finance']
  ) then
    raise exception 'Only finance, an admin or the owner can record a verified payment.';
  end if;
  if v_installment.status = 'waived' then
    raise exception 'A waived installment cannot accept a payment.';
  end if;

  v_installment_paid := v_installment.amount_paid + p_amount;
  if v_installment_paid > v_installment.amount_due then
    raise exception 'The payment is more than the installment balance.';
  end if;

  select * into v_invoice
  from public.invoices
  where id = v_installment.invoice_id
    and organization_id = v_installment.organization_id
  for update;
  if not found then
    raise exception 'Invoice not found.';
  end if;
  if v_invoice.status in ('pending_approval', 'rejected') then
    raise exception 'Approve the invoice before recording a payment.';
  end if;

  insert into public.payments (
    organization_id, invoice_id, installment_id, amount, paid_at,
    method, reference, note, recorded_by
  )
  values (
    v_installment.organization_id, v_invoice.id, v_installment.id, p_amount,
    v_paid_at::date, v_method, v_reference,
    'Installment ' || v_installment.installment_number::text || ': '
      || v_installment.label,
    auth.uid()
  );

  update public.payment_installments
  set amount_paid = v_installment_paid,
      status = case
        when v_installment_paid >= amount_due then 'paid'
        else 'partial'
      end,
      paid_at = case
        when v_installment_paid >= amount_due then v_paid_at
        else null
      end,
      payment_method = v_method,
      payment_reference = coalesce(v_reference, payment_reference),
      updated_at = now()
  where id = v_installment.id;

  select coalesce(sum(amount), 0) into v_invoice_paid
  from public.payments
  where invoice_id = v_invoice.id and voided_at is null;
  v_invoice_balance := greatest(v_invoice.total_amount - v_invoice_paid, 0);
  v_status := case
    when v_invoice_balance = 0 then 'paid'
    when v_invoice_paid > 0 then 'part_paid'
    else 'sent'
  end;
  update public.invoices
  set amount_paid = v_invoice_paid,
      status = v_status,
      paid_at = case when v_status = 'paid' then coalesce(paid_at, v_paid_at) else null end
  where id = v_invoice.id;

  select coalesce(sum(p.amount), 0) into v_deal_paid
  from public.payments p
  join public.invoices i on i.id = p.invoice_id and i.organization_id = p.organization_id
  where i.opportunity_id = v_invoice.opportunity_id
    and i.organization_id = v_invoice.organization_id
    and p.voided_at is null;

  update public.opportunities
  set amount_paid = least(v_deal_paid, value),
      stage_before_won = case when stage <> 'Closed Won' then stage else stage_before_won end,
      stage = 'Closed Won',
      probability = 100,
      closed_date = coalesce(closed_date, v_paid_at::date),
      last_activity = 'Just now'
  where id = v_invoice.opportunity_id
    and organization_id = v_invoice.organization_id;

  insert into public.activities (
    organization_id, opportunity_id, type, text, created_by
  )
  values (
    v_invoice.organization_id, v_invoice.opportunity_id, 'won',
    'Verified installment payment of ' || p_amount::text
      || ' recorded for invoice ' || v_invoice.invoice_number
      || '. Remaining invoice balance: ' || v_invoice_balance::text || '.',
    auth.uid()
  );

  insert into public.audit_log (
    organization_id, actor_id, action, entity, entity_id, metadata
  )
  values (
    v_invoice.organization_id, auth.uid(), 'installment.payment_recorded',
    'payment_installment', v_installment.id,
    jsonb_build_object(
      'invoice_id', v_invoice.id,
      'amount', p_amount,
      'method', v_method,
      'reference', v_reference,
      'amount_paid', v_installment_paid,
      'invoice_balance', v_invoice_balance
    )
  );

  return jsonb_build_object(
    'installment_id', v_installment.id,
    'amount_paid', v_installment_paid,
    'installment_balance', v_installment.amount_due - v_installment_paid,
    'invoice_amount_paid', v_invoice_paid,
    'invoice_balance', v_invoice_balance,
    'invoice_status', v_status
  );
end;
$func$;

revoke all on function public.record_installment_payment(uuid, numeric, text, text, timestamptz) from public, anon;
grant execute on function public.record_installment_payment(uuid, numeric, text, text, timestamptz) to authenticated;

create or replace function public.submit_installment_payment_confirmation(
  p_installment_id uuid,
  p_reference text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_installment public.payment_installments%rowtype;
  v_reference text := nullif(btrim(p_reference), '');
begin
  if auth.uid() is null then
    raise exception 'Sign in to submit a payment confirmation.';
  end if;
  if v_reference is null or length(v_reference) > 240 then
    raise exception 'Enter a payment reference of 1 to 240 characters.';
  end if;

  select * into v_installment
  from public.payment_installments
  where id = p_installment_id;
  if not found then
    raise exception 'Installment not found.';
  end if;
  if not public.has_organization_role(
    v_installment.organization_id, array['sales_rep']
  ) or not public.owns_opportunity(v_installment.opportunity_id, v_installment.organization_id) then
    raise exception 'You can only submit payment confirmations for your own deals.';
  end if;
  if v_installment.status in ('paid', 'waived') then
    raise exception 'This installment is already settled.';
  end if;

  update public.payment_installments
  set client_marked_paid_at = now(),
      payment_reference = v_reference,
      updated_at = now()
  where id = v_installment.id;

  insert into public.audit_log (
    organization_id, actor_id, action, entity, entity_id, metadata
  )
  values (
    v_installment.organization_id, auth.uid(),
    'installment.payment_confirmation_submitted',
    'payment_installment', v_installment.id,
    jsonb_build_object('reference', v_reference)
  );
  insert into public.activities (
    organization_id, opportunity_id, type, text, created_by, metadata
  )
  values (
    v_installment.organization_id, v_installment.opportunity_id,
    'payment_confirmation',
    'A payment confirmation was submitted for installment '
      || v_installment.installment_number::text || ' (' || v_installment.label || ').',
    auth.uid(),
    jsonb_build_object('installment_id', v_installment.id, 'reference', v_reference)
  );
  return true;
end;
$func$;

revoke all on function public.submit_installment_payment_confirmation(uuid, text) from public, anon;
grant execute on function public.submit_installment_payment_confirmation(uuid, text) to authenticated;

create or replace function public.refresh_payment_installment_statuses()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare changed integer;
begin
  update public.payment_installments
  set status = case
        when due_date < current_date then 'overdue'
        when due_date <= current_date + 3 then 'due_soon'
        else 'scheduled'
      end,
      updated_at = now()
  where status in ('scheduled', 'due_soon', 'overdue')
    and status is distinct from case
      when due_date < current_date then 'overdue'
      when due_date <= current_date + 3 then 'due_soon'
      else 'scheduled'
    end;
  get diagnostics changed = row_count;
  return changed;
end;
$func$;

revoke all on function public.refresh_payment_installment_statuses() from public, anon, authenticated;
grant execute on function public.refresh_payment_installment_statuses() to service_role;

-- ============================================================
-- 4. Token-hash-only public payment portal
-- ============================================================
create table if not exists public.portal_links (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  opportunity_id uuid not null,
  invoice_id uuid not null,
  expires_at timestamptz not null default (now() + interval '90 days'),
  revoked_at timestamptz,
  last_viewed_at timestamptz,
  view_count bigint not null default 0 check (view_count >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint portal_links_org_opportunity_fkey
    foreign key (organization_id, opportunity_id)
    references public.opportunities (organization_id, id) on delete cascade,
  constraint portal_links_org_invoice_fkey
    foreign key (organization_id, invoice_id)
    references public.invoices (organization_id, id) on delete cascade,
  constraint portal_links_org_opportunity_invoice_fkey
    foreign key (organization_id, opportunity_id, invoice_id)
    references public.invoices (organization_id, opportunity_id, id) on delete cascade
);

create index if not exists portal_links_invoice_idx
  on public.portal_links (invoice_id, created_at desc);
alter table public.portal_links enable row level security;
revoke all on public.portal_links from public, anon, authenticated;

create table if not exists public.org_webhook_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists org_webhook_keys_org_active_idx
  on public.org_webhook_keys (organization_id) where revoked_at is null;
alter table public.org_webhook_keys enable row level security;
revoke all on public.org_webhook_keys from public, anon, authenticated;

create table if not exists public.email_dispatch_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  digest_date date not null,
  sent_at timestamptz,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'failed')),
  error_code text,
  created_at timestamptz not null default now(),
  unique (organization_id, digest_date)
);
alter table public.email_dispatch_log enable row level security;
revoke all on public.email_dispatch_log from public, anon, authenticated;
grant select, insert, update, delete on public.email_dispatch_log to service_role;

create or replace function public.create_payment_portal_link(
  p_invoice_id uuid,
  p_expires_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_invoice public.invoices%rowtype;
  v_token text;
  v_expires timestamptz := coalesce(p_expires_at, now() + interval '90 days');
begin
  if auth.uid() is null then
    raise exception 'Sign in to create a payment portal link.';
  end if;
  select * into v_invoice
  from public.invoices where id = p_invoice_id;
  if not found then raise exception 'Invoice not found.'; end if;
  if not public.has_organization_role(
    v_invoice.organization_id, array['owner', 'admin', 'finance']
  ) and not (
    public.has_organization_role(v_invoice.organization_id, array['sales_rep'])
    and public.owns_opportunity(v_invoice.opportunity_id, v_invoice.organization_id)
  ) then
    raise exception 'You do not have access to this invoice.';
  end if;
  if v_invoice.status not in ('approved', 'sent', 'part_paid', 'paid') then
    raise exception 'Only approved invoices can be shared with a customer.';
  end if;
  if not exists (
    select 1 from public.subscriptions s
    where s.organization_id = v_invoice.organization_id
      and s.portal_enabled
      and s.status in ('trialing', 'active')
  ) then
    raise exception 'The client portal is not enabled for this organization.';
  end if;
  if v_expires <= now() or v_expires > now() + interval '1 year' then
    raise exception 'Portal links must expire within one year.';
  end if;

  v_token := translate(
    rtrim(encode(gen_random_bytes(32), 'base64'), '='),
    '+/', '-_'
  );
  insert into public.portal_links (
    token_hash, organization_id, opportunity_id, invoice_id, expires_at, created_by
  )
  values (
    encode(digest(v_token, 'sha256'), 'hex'),
    v_invoice.organization_id, v_invoice.opportunity_id, v_invoice.id, v_expires, auth.uid()
  );
  return jsonb_build_object('token', v_token, 'expires_at', v_expires);
end;
$func$;

revoke all on function public.create_payment_portal_link(uuid, timestamptz) from public, anon;
grant execute on function public.create_payment_portal_link(uuid, timestamptz) to authenticated;

create or replace function public.get_public_payment_portal(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_link public.portal_links%rowtype;
  v_result jsonb;
begin
  if p_token is null or length(p_token) < 40 or length(p_token) > 64 then
    return null;
  end if;
  select * into v_link
  from public.portal_links pl
  where pl.token_hash = encode(digest(p_token, 'sha256'), 'hex')
    and pl.revoked_at is null
    and pl.expires_at > now()
  for update;
  if not found then return null; end if;
  if not exists (
    select 1 from public.subscriptions s
    where s.organization_id = v_link.organization_id
      and s.portal_enabled
      and s.status in ('trialing', 'active')
  ) then
    return null;
  end if;

  update public.portal_links
  set last_viewed_at = now(), view_count = view_count + 1
  where id = v_link.id;

  select jsonb_build_object(
    'organization', jsonb_build_object(
      'name', org.name,
      'currency', org.currency,
      'payment_instructions', jsonb_strip_nulls(jsonb_build_object(
        'bank_name', rules.payment_instructions -> 'bank_name',
        'account_name', rules.payment_instructions -> 'account_name',
        'account_number', rules.payment_instructions -> 'account_number',
        'notes', rules.payment_instructions -> 'notes',
        'payment_url', rules.payment_instructions -> 'payment_url',
        'mobile_money', rules.payment_instructions -> 'mobile_money'
      )),
      'white_label_portal', sub.white_label_portal
    ),
    'invoice', jsonb_build_object(
      'id', inv.id,
      'invoice_number', inv.invoice_number,
      'description', inv.description,
      'total_amount', inv.total_amount,
      'amount_paid', coalesce(inv.amount_paid, 0),
      'balance', greatest(inv.total_amount - coalesce(inv.amount_paid, 0), 0),
      'due_date', inv.due_date,
      'status', inv.status
    ),
    'opportunity', jsonb_build_object('company', opp.company),
    'installments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pi.id,
        'installment_number', pi.installment_number,
        'label', pi.label,
        'amount_due', pi.amount_due,
        'amount_paid', pi.amount_paid,
        'balance', greatest(pi.amount_due - pi.amount_paid, 0),
        'due_date', pi.due_date,
        'status', pi.status,
        'paid_at', pi.paid_at,
        'client_marked_paid_at', pi.client_marked_paid_at
      ) order by pi.installment_number)
      from public.payment_installments pi
      where pi.invoice_id = inv.id and pi.organization_id = inv.organization_id
    ), '[]'::jsonb)
  ) into v_result
  from public.invoices inv
  join public.organizations org on org.id = inv.organization_id
  join public.opportunities opp
    on opp.id = inv.opportunity_id and opp.organization_id = inv.organization_id
  join public.subscriptions sub on sub.organization_id = org.id
  left join public.organization_approval_rules rules on rules.organization_id = org.id
  where inv.id = v_link.invoice_id
    and inv.organization_id = v_link.organization_id
    and inv.status in ('approved', 'sent', 'part_paid', 'paid');

  return v_result;
end;
$func$;

revoke all on function public.get_public_payment_portal(text) from public;
grant execute on function public.get_public_payment_portal(text) to anon, authenticated, service_role;

create or replace function public.confirm_public_installment_payment(
  p_token text,
  p_installment_id uuid,
  p_reference text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_link public.portal_links%rowtype;
  v_installment public.payment_installments%rowtype;
  v_reference text := nullif(btrim(p_reference), '');
begin
  if p_token is null or length(p_token) < 40 or length(p_token) > 64 then
    raise exception 'This payment link is invalid or expired.';
  end if;
  if v_reference is null or length(v_reference) > 240 then
    raise exception 'Enter a payment reference of 1 to 240 characters.';
  end if;

  select * into v_link
  from public.portal_links
  where token_hash = encode(digest(p_token, 'sha256'), 'hex')
    and revoked_at is null and expires_at > now();
  if not found then raise exception 'This payment link is invalid or expired.'; end if;
  if not exists (
    select 1 from public.subscriptions s
    where s.organization_id = v_link.organization_id
      and s.portal_enabled
      and s.status in ('trialing', 'active')
  ) then
    raise exception 'This payment link is no longer available.';
  end if;

  select * into v_installment
  from public.payment_installments
  where id = p_installment_id
    and invoice_id = v_link.invoice_id
    and organization_id = v_link.organization_id
  for update;
  if not found then raise exception 'Installment not found for this payment link.'; end if;
  if v_installment.status in ('paid', 'waived') then
    raise exception 'This installment is already settled.';
  end if;

  update public.payment_installments
  set client_marked_paid_at = now(),
      payment_reference = v_reference,
      updated_at = now()
  where id = v_installment.id;
  insert into public.audit_log (
    organization_id, actor_id, action, entity, entity_id, metadata
  )
  values (
    v_installment.organization_id, null,
    'installment.public_payment_confirmation_submitted',
    'payment_installment', v_installment.id,
    jsonb_build_object('reference', v_reference)
  );
  insert into public.activities (
    organization_id, opportunity_id, type, text, metadata
  )
  values (
    v_installment.organization_id, v_installment.opportunity_id,
    'payment_confirmation',
    'A customer submitted a payment confirmation for installment '
      || v_installment.installment_number::text || ' (' || v_installment.label || ').',
    jsonb_build_object('installment_id', v_installment.id, 'reference', v_reference)
  );
  return true;
end;
$func$;

revoke all on function public.confirm_public_installment_payment(text, uuid, text) from public;
grant execute on function public.confirm_public_installment_payment(text, uuid, text) to anon, authenticated, service_role;

-- Revoke a portal URL without exposing or storing its raw token.
create or replace function public.revoke_payment_portal_link(p_link_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_link public.portal_links%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in to revoke a payment link.'; end if;
  select * into v_link from public.portal_links where id = p_link_id for update;
  if not found then return false; end if;
  if not public.has_organization_role(
    v_link.organization_id, array['owner', 'admin', 'finance']
  ) then
    raise exception 'Only finance, an admin or the owner can revoke payment links.';
  end if;
  update public.portal_links set revoked_at = coalesce(revoked_at, now()) where id = v_link.id;
  return true;
end;
$func$;

revoke all on function public.revoke_payment_portal_link(uuid) from public, anon;
grant execute on function public.revoke_payment_portal_link(uuid) to authenticated;

-- A viewer never gets direct access to the full opportunity row (which
-- contains CRM notes and customer contact fields). Use this financial-only
-- projection for bookkeeper reporting instead.
create or replace function public.get_viewer_opportunity_financial_summary(
  target_organization_id uuid
)
returns table (
  id uuid,
  company text,
  stage text,
  booked_value numeric,
  amount_paid numeric,
  balance numeric,
  closed_date date
)
language sql
stable
security definer
set search_path = public, pg_temp
as $func$
  select
    o.id,
    o.company,
    o.stage,
    o.value,
    coalesce(o.amount_paid, 0),
    greatest(o.value - coalesce(o.amount_paid, 0), 0),
    o.closed_date
  from public.opportunities o
  where o.organization_id = target_organization_id
    and o.deleted_at is null
    and public.has_organization_role(target_organization_id, array['viewer']);
$func$;

revoke all on function public.get_viewer_opportunity_financial_summary(uuid) from public, anon;
grant execute on function public.get_viewer_opportunity_financial_summary(uuid) to authenticated;

drop policy if exists invoices_select on public.invoices;
create policy invoices_select on public.invoices
  for select using (
    public.is_organization_member(organization_id)
    and (
      public.has_organization_role(
        organization_id, array['owner', 'admin', 'finance', 'viewer']
      )
      or created_by = (select auth.uid())
      or exists (
        select 1 from public.opportunities o
        where o.id = opportunity_id
          and o.organization_id = invoices.organization_id
          and o.owner_id = (select auth.uid())
      )
    )
  );

drop policy if exists invoice_installments_select on public.invoice_installments;
create policy invoice_installments_select on public.invoice_installments
  for select using (
    exists (
      select 1
      from public.invoices i
      where i.id = invoice_installments.invoice_id
        and i.organization_id = invoice_installments.organization_id
        and (
          public.has_organization_role(
            i.organization_id, array['owner', 'admin', 'finance', 'viewer']
          )
          or i.created_by = (select auth.uid())
          or exists (
            select 1
            from public.opportunities o
            where o.id = i.opportunity_id
              and o.organization_id = i.organization_id
              and o.owner_id = (select auth.uid())
          )
        )
    )
  );

drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments
  for select using (
    public.is_organization_member(organization_id)
    and (
      public.has_organization_role(
        organization_id, array['owner', 'admin', 'finance', 'viewer']
      )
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

drop policy if exists churn_records_select on public.churn_records;
create policy churn_records_select on public.churn_records
  for select using (
    public.is_organization_owner(organization_id)
    or public.has_organization_role(
      organization_id, array['admin', 'finance', 'viewer']
    )
    or recorded_by = (select auth.uid())
    or exists (
      select 1
      from public.opportunities o
      where o.id = churn_records.opportunity_id
        and o.organization_id = churn_records.organization_id
        and o.owner_id = (select auth.uid())
    )
  );

drop policy if exists opportunities_block_viewer_base_access on public.opportunities;
create policy opportunities_block_viewer_base_access on public.opportunities
  as restrictive for all
  using (not public.has_organization_role(organization_id, array['viewer']))
  with check (not public.has_organization_role(organization_id, array['viewer']));

drop policy if exists accounts_block_viewer_access on public.accounts;
create policy accounts_block_viewer_access on public.accounts
  as restrictive for all
  using (not public.has_organization_role(organization_id, array['viewer']))
  with check (not public.has_organization_role(organization_id, array['viewer']));

drop policy if exists contacts_block_viewer_access on public.contacts;
create policy contacts_block_viewer_access on public.contacts
  as restrictive for all
  using (not public.has_organization_role(organization_id, array['viewer']))
  with check (not public.has_organization_role(organization_id, array['viewer']));

drop policy if exists activities_block_viewer_write on public.activities;
create policy activities_block_viewer_write on public.activities
  as restrictive for insert
  with check (not public.has_organization_role(organization_id, array['viewer']));
drop policy if exists activities_block_viewer_update on public.activities;
create policy activities_block_viewer_update on public.activities
  as restrictive for update
  using (not public.has_organization_role(organization_id, array['viewer']))
  with check (not public.has_organization_role(organization_id, array['viewer']));
drop policy if exists activities_block_viewer_delete on public.activities;
create policy activities_block_viewer_delete on public.activities
  as restrictive for delete
  using (not public.has_organization_role(organization_id, array['viewer']));

drop policy if exists invoices_block_viewer_insert on public.invoices;
create policy invoices_block_viewer_insert on public.invoices
  as restrictive for insert
  with check (not public.has_organization_role(organization_id, array['viewer']));
drop policy if exists invoices_block_viewer_update on public.invoices;
create policy invoices_block_viewer_update on public.invoices
  as restrictive for update
  using (not public.has_organization_role(organization_id, array['viewer']))
  with check (not public.has_organization_role(organization_id, array['viewer']));
drop policy if exists invoices_block_viewer_delete on public.invoices;
create policy invoices_block_viewer_delete on public.invoices
  as restrictive for delete
  using (not public.has_organization_role(organization_id, array['viewer']));

drop policy if exists churn_block_viewer_insert on public.churn_records;
create policy churn_block_viewer_insert on public.churn_records
  as restrictive for insert
  with check (not public.has_organization_role(organization_id, array['viewer']));
drop policy if exists churn_block_viewer_update on public.churn_records;
create policy churn_block_viewer_update on public.churn_records
  as restrictive for update
  using (not public.has_organization_role(organization_id, array['viewer']))
  with check (not public.has_organization_role(organization_id, array['viewer']));
drop policy if exists churn_block_viewer_delete on public.churn_records;
create policy churn_block_viewer_delete on public.churn_records
  as restrictive for delete
  using (not public.has_organization_role(organization_id, array['viewer']));

drop policy if exists opportunity_history_block_viewer_access on public.opportunity_history;
create policy opportunity_history_block_viewer_access on public.opportunity_history
  as restrictive for all
  using (not public.has_organization_role(organization_id, array['viewer']))
  with check (not public.has_organization_role(organization_id, array['viewer']));

notify pgrst, 'reload schema';
