-- SalesFlow patch 14 — finance follow-ups: void a payment, default payment
-- terms, admin access to the audit log.
-- Apply after patch-13-roles-finance-payments.sql.
-- Safe to run more than once.

-- ============================================================
-- 1. A payment can be voided, never deleted
-- ============================================================
alter table public.payments
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id) on delete set null,
  add column if not exists void_reason text;

create index if not exists payments_active_invoice_idx
  on public.payments (invoice_id)
  where voided_at is null;

-- The stage the deal had before a payment moved it to Closed Won, so a full
-- void can put it back where it was.
alter table public.opportunities
  add column if not exists stage_before_won text;

-- ============================================================
-- 2. Organization default payment terms
-- ============================================================
alter table public.organizations
  add column if not exists default_payment_terms text not null default 'net_30',
  add column if not exists default_installment_count int not null default 3;

do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.organizations'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%default_payment_terms%'
  loop
    execute format('alter table public.organizations drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.organizations
  add constraint organizations_default_terms_check
  check (
    default_payment_terms in ('due_on_receipt', 'net_15', 'net_30', 'net_60', 'installments')
    and default_installment_count between 1 and 24
  );

create or replace function public.set_default_payment_terms(
  p_organization_id uuid,
  p_terms text,
  p_count int default 3
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_count int := coalesce(p_count, 3);
begin
  if auth.uid() is null then
    raise exception 'Sign in to change payment terms.';
  end if;
  if p_terms not in ('due_on_receipt', 'net_15', 'net_30', 'net_60', 'installments') then
    raise exception 'Choose a valid payment term.';
  end if;
  if v_count < 1 or v_count > 24 then
    raise exception 'Choose between 1 and 24 installments.';
  end if;
  if not public.has_organization_role(p_organization_id, array['owner', 'admin', 'finance']) then
    raise exception 'Only finance, an admin or the owner can set the default terms.';
  end if;

  update public.organizations
  set default_payment_terms = p_terms,
      default_installment_count = v_count
  where id = p_organization_id;

  insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, metadata)
  values (
    p_organization_id,
    auth.uid(),
    'organization.payment_terms_changed',
    'organization',
    p_organization_id,
    jsonb_build_object('terms', p_terms, 'installments', v_count)
  );

  return jsonb_build_object('terms', p_terms, 'installments', v_count);
end;
$func$;

revoke all on function public.set_default_payment_terms(uuid, text, int) from public, anon;
grant execute on function public.set_default_payment_terms(uuid, text, int) to authenticated;

-- ============================================================
-- 3. Record a payment (voided rows never count)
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

  -- The active payment rows are the source of truth, not the cached column.
  select coalesce(sum(amount), 0) into v_paid
  from public.payments
  where invoice_id = v_invoice.id
    and voided_at is null;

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
  where invoice_id = v_invoice.id
    and voided_at is null;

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
  set stage_before_won = case
        when stage is distinct from 'Closed Won' then stage
        else stage_before_won
      end,
      stage = 'Closed Won',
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
-- 4. Void a payment and put the numbers back
-- ============================================================
create or replace function public.void_invoice_payment(
  p_payment_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  v_payment public.payments%rowtype;
  v_invoice public.invoices%rowtype;
  v_paid numeric(14,2);
  v_balance numeric(14,2);
  v_status text;
  v_deal_value numeric(14,2);
  v_stage text;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if auth.uid() is null then
    raise exception 'Sign in to void a payment.';
  end if;
  if length(v_reason) < 3 then
    raise exception 'Give a short reason for the void.';
  end if;

  select * into v_payment
  from public.payments
  where id = p_payment_id
  for update;

  if not found then
    raise exception 'Payment not found.';
  end if;
  if v_payment.voided_at is not null then
    raise exception 'That payment is already voided.';
  end if;

  if not public.has_organization_role(v_payment.organization_id, array['owner', 'admin', 'finance']) then
    raise exception 'Only finance, an admin or the owner can void a payment.';
  end if;

  select * into v_invoice
  from public.invoices
  where id = v_payment.invoice_id
  for update;

  if not found then
    raise exception 'Invoice not found.';
  end if;

  update public.payments
  set voided_at = now(),
      voided_by = auth.uid(),
      void_reason = v_reason
  where id = v_payment.id;

  select coalesce(sum(amount), 0) into v_paid
  from public.payments
  where invoice_id = v_invoice.id
    and voided_at is null;

  v_balance := greatest(v_invoice.total_amount - v_paid, 0);
  -- A voided payment leaves the invoice open again, so it goes back to 'sent'.
  v_status := case
    when v_paid <= 0 then 'sent'
    when v_balance <= 0 then 'paid'
    else 'part_paid'
  end;

  update public.invoices
  set amount_paid = v_paid,
      status = v_status,
      paid_at = case when v_balance <= 0 then coalesce(paid_at, now()) else null end
  where id = v_invoice.id;

  select value, stage_before_won into v_deal_value, v_stage
  from public.opportunities
  where id = v_invoice.opportunity_id
    and organization_id = v_invoice.organization_id
  for update;

  update public.opportunities
  set amount_paid = least(v_paid, coalesce(v_deal_value, v_paid)),
      stage = case
        when v_paid <= 0 and stage = 'Closed Won'
          then coalesce(nullif(v_stage, ''), 'Negotiation')
        else stage
      end,
      probability = case
        when v_paid <= 0 and stage = 'Closed Won' then 85
        else probability
      end,
      closed_date = case when v_paid <= 0 and stage = 'Closed Won' then null else closed_date end,
      stage_before_won = case when v_paid <= 0 then null else stage_before_won end,
      last_activity = 'Just now'
  where id = v_invoice.opportunity_id
    and organization_id = v_invoice.organization_id;

  insert into public.activities (
    organization_id, opportunity_id, type, text, created_by
  )
  values (
    v_invoice.organization_id,
    v_invoice.opportunity_id,
    'note',
    'Payment of ' || v_payment.amount::text || ' on invoice ' || v_invoice.invoice_number
      || ' was voided. Reason: ' || v_reason || '. Balance due: ' || v_balance::text || '.',
    auth.uid()
  );

  insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, metadata)
  values (
    v_invoice.organization_id,
    auth.uid(),
    'payment.voided',
    'payment',
    v_payment.id,
    jsonb_build_object(
      'invoice_id', v_invoice.id,
      'invoice_number', v_invoice.invoice_number,
      'amount', v_payment.amount,
      'reason', v_reason,
      'amount_paid_after', v_paid
    )
  );

  return jsonb_build_object(
    'invoice_id', v_invoice.id,
    'amount_paid', v_paid,
    'balance', v_balance,
    'status', v_status
  );
end;
$func$;

revoke all on function public.void_invoice_payment(uuid, text) from public, anon;
grant execute on function public.void_invoice_payment(uuid, text) to authenticated;

-- ============================================================
-- 5. The audit log is for the owner and admins
-- ============================================================
drop policy if exists audit_log_select_owner on public.audit_log;
drop policy if exists audit_log_select_manager on public.audit_log;
create policy audit_log_select_manager on public.audit_log
  for select using (public.has_organization_role(organization_id, array['owner', 'admin']));

notify pgrst, 'reload schema';
