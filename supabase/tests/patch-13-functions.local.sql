-- Local harness for patch-13-roles-finance-payments.sql.
-- Runs on a throwaway Postgres built from schema.sql, patch-01..patch-12,
-- patch-13, with small stand-ins for auth.users, auth.uid() and the three
-- Supabase roles. It never touches a hosted database.
\set ON_ERROR_STOP on

-- ---------- helpers ----------
drop table if exists public.test_results cascade;
create table public.test_results (id serial primary key, name text, ok boolean, detail text);
grant all on public.test_results to authenticated;
grant usage, select on sequence public.test_results_id_seq to authenticated;

create or replace function public.test_check(p_name text, p_ok boolean, p_detail text default null)
returns void language sql as $$
  insert into public.test_results(name, ok, detail) values (p_name, p_ok, p_detail);
$$;

create or replace function public.test_expect_ok(p_name text, p_sql text)
returns void language plpgsql as $$
begin
  execute p_sql;
  perform public.test_check(p_name, true, 'completed');
exception when others then
  perform public.test_check(p_name, false, sqlerrm);
end $$;

create or replace function public.test_expect_error(p_name text, p_sql text)
returns void language plpgsql as $$
begin
  execute p_sql;
  perform public.test_check(p_name, false, 'no error was raised');
exception when others then
  perform public.test_check(p_name, true, sqlerrm);
end $$;

create or replace function public.test_expect_error_matching(p_name text, p_sql text, p_pattern text)
returns void language plpgsql as $$
begin
  execute p_sql;
  perform public.test_check(p_name, false, 'no error was raised');
exception when others then
  perform public.test_check(p_name, sqlerrm ilike p_pattern, sqlerrm);
end $$;

grant execute on function public.test_check(text, boolean, text) to authenticated;
grant execute on function public.test_expect_error_matching(text, text, text) to authenticated;
grant execute on function public.test_expect_ok(text, text) to authenticated;
grant execute on function public.test_expect_error(text, text) to authenticated;

-- ---------- data ----------
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'owner@local.test'),
  ('22222222-2222-4222-8222-222222222222', 'admin@local.test'),
  ('33333333-3333-4333-8333-333333333333', 'finance@local.test'),
  ('44444444-4444-4444-8444-444444444444', 'rep@local.test'),
  ('55555555-5555-4555-8555-555555555555', 'rep2@local.test');

insert into public.organizations (id, name, slug)
values ('99999999-9999-4999-8999-999999999999', 'Local Test Org', 'local-test-org');

insert into public.organization_members (organization_id, user_id, role, status) values
  ('99999999-9999-4999-8999-999999999999', '11111111-1111-4111-8111-111111111111', 'owner', 'active'),
  ('99999999-9999-4999-8999-999999999999', '22222222-2222-4222-8222-222222222222', 'admin', 'active'),
  ('99999999-9999-4999-8999-999999999999', '33333333-3333-4333-8333-333333333333', 'finance', 'active'),
  ('99999999-9999-4999-8999-999999999999', '44444444-4444-4444-8444-444444444444', 'sales_rep', 'active'),
  ('99999999-9999-4999-8999-999999999999', '55555555-5555-4555-8555-555555555555', 'sales_rep', 'active');

-- The ownership trigger needs a caller; this stand-in session owns the seed rows.
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);

insert into public.opportunities (id, organization_id, company, contact, stage, value, probability, owner, owner_id, expected_close_date) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '99999999-9999-4999-8999-999999999999', 'Alpha Co', 'Ada', 'Proposal', 50000, 60, 'Rep One', '44444444-4444-4444-8444-444444444444', '2027-01-31'),
  ('aaaaaaaa-0000-4000-8000-000000000002', '99999999-9999-4999-8999-999999999999', 'Beta Co', 'Bola', 'Proposal', 10000, 50, 'Rep One', '44444444-4444-4444-8444-444444444444', '2027-01-31'),
  ('aaaaaaaa-0000-4000-8000-000000000003', '99999999-9999-4999-8999-999999999999', 'Gamma Co', 'Chidi', 'Proposal', 20000, 40, 'Rep Two', '55555555-5555-4555-8555-555555555555', '2027-01-31');

insert into public.invoices (id, organization_id, opportunity_id, invoice_number, description, amount, subtotal, total_amount, due_date, status, created_by) values
  ('bbbbbbbb-0000-4000-8000-000000000001', '99999999-9999-4999-8999-999999999999', 'aaaaaaaa-0000-4000-8000-000000000001', 'INV-1', 'Alpha build', 50000, 50000, 50000, '2027-01-15', 'approved', '44444444-4444-4444-8444-444444444444'),
  ('bbbbbbbb-0000-4000-8000-000000000002', '99999999-9999-4999-8999-999999999999', 'aaaaaaaa-0000-4000-8000-000000000002', 'INV-2', 'Beta build', 10000, 10000, 10000, '2027-01-15', 'approved', '44444444-4444-4444-8444-444444444444'),
  ('bbbbbbbb-0000-4000-8000-000000000003', '99999999-9999-4999-8999-999999999999', 'aaaaaaaa-0000-4000-8000-000000000003', 'INV-3', 'Gamma build', 20000, 20000, 20000, '2027-01-15', 'approved', '55555555-5555-4555-8555-555555555555'),
  ('bbbbbbbb-0000-4000-8000-000000000004', '99999999-9999-4999-8999-999999999999', 'aaaaaaaa-0000-4000-8000-000000000001', 'INV-4', 'Alpha retainer', 1000, 1000, 1000, '2027-01-15', 'pending_approval', '44444444-4444-4444-8444-444444444444'),
  ('bbbbbbbb-0000-4000-8000-000000000005', '99999999-9999-4999-8999-999999999999', 'aaaaaaaa-0000-4000-8000-000000000002', 'INV-5', 'Tiny invoice', 0.10, 0.10, 0.10, '2027-01-15', 'approved', '44444444-4444-4444-8444-444444444444');

insert into public.churn_records (organization_id, opportunity_id, churned_at, outstanding_amount, reason, recorded_by) values
  ('99999999-9999-4999-8999-999999999999', 'aaaaaaaa-0000-4000-8000-000000000003', '2026-12-01', 0, 'Budget cut', '11111111-1111-4111-8111-111111111111');

select public.test_check('finance role accepts a finance member', exists (
  select 1 from public.organization_members
  where user_id = '33333333-3333-4333-8333-333333333333' and role = 'finance'
));

-- ---------- owner session ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);

select public.test_expect_ok('owner changes a rep role to finance',
  $sql$select public.set_member_role('99999999-9999-4999-8999-999999999999'::uuid, '55555555-5555-4555-8555-555555555555'::uuid, 'finance')$sql$);
select public.test_expect_error_matching('owner role cannot be changed',
  $sql$select public.set_member_role('99999999-9999-4999-8999-999999999999'::uuid, '11111111-1111-4111-8111-111111111111'::uuid, 'admin')$sql$,
  '%The owner role cannot be changed%');
select public.test_expect_error_matching('a non-member target is rejected',
  $sql$select public.set_member_role('99999999-9999-4999-8999-999999999999'::uuid, '66666666-6666-4666-8666-666666666666'::uuid, 'admin')$sql$,
  '%not a member%');
select public.test_expect_error('nobody can make a new owner',
  $sql$select public.set_member_role('99999999-9999-4999-8999-999999999999'::uuid, '44444444-4444-4444-8444-444444444444'::uuid, 'owner')$sql$);
select public.test_expect_error('invalid role is rejected',
  $sql$select public.set_member_role('99999999-9999-4999-8999-999999999999'::uuid, '44444444-4444-4444-8444-444444444444'::uuid, 'superuser')$sql$);
reset role;

select public.test_check('role change is saved',
  (select role from public.organization_members where user_id = '55555555-5555-4555-8555-555555555555') = 'finance');
select public.test_check('role change writes an audit row',
  exists (select 1 from public.audit_log
          where action = 'member.role_changed'
            and entity_id = '55555555-5555-4555-8555-555555555555'
            and metadata->>'to' = 'finance'
            and metadata->>'from' = 'sales_rep'));

-- ---------- admin session ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
select public.test_expect_ok('admin changes a role back to sales rep',
  $sql$select public.set_member_role('99999999-9999-4999-8999-999999999999'::uuid, '55555555-5555-4555-8555-555555555555'::uuid, 'sales_rep')$sql$);
reset role;
select public.test_check('admin role change is saved',
  (select role from public.organization_members where user_id = '55555555-5555-4555-8555-555555555555') = 'sales_rep');

-- ---------- rep session ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', false);
select public.test_expect_error('a rep cannot change roles',
  $sql$select public.set_member_role('99999999-9999-4999-8999-999999999999'::uuid, '55555555-5555-4555-8555-555555555555'::uuid, 'admin')$sql$);
select public.test_expect_error('a rep cannot record a payment',
  $sql$select public.record_invoice_payment('bbbbbbbb-0000-4000-8000-000000000001'::uuid, 1000)$sql$);
select public.test_expect_error('a rep cannot insert a payment row',
  $sql$insert into public.payments (organization_id, invoice_id, amount, paid_at, method, recorded_by)
       values ('99999999-9999-4999-8999-999999999999'::uuid, 'bbbbbbbb-0000-4000-8000-000000000001'::uuid, 500, current_date, 'cash', '44444444-4444-4444-8444-444444444444'::uuid)$sql$);
select public.test_expect_error('a rep cannot set Closed Won through the app path',
  $sql$update public.opportunities set stage = 'Closed Won' where id = 'aaaaaaaa-0000-4000-8000-000000000002'::uuid$sql$);
select public.test_expect_error_matching('a rep cannot insert a Closed Won deal',
  $sql$insert into public.opportunities (organization_id, company, stage, value, owner)
       values ('99999999-9999-4999-8999-999999999999'::uuid, 'Rep Won Co', 'Closed Won', 100, 'Rep One')$sql$,
  '%Only finance can close a deal as won%');
select public.test_expect_ok('a rep can still set Closed Lost',
  $sql$update public.opportunities set stage = 'Closed Lost' where id = 'aaaaaaaa-0000-4000-8000-000000000002'::uuid$sql$);
reset role;

select public.test_check('Closed Lost was saved for the rep',
  (select stage from public.opportunities where id = 'aaaaaaaa-0000-4000-8000-000000000002') = 'Closed Lost');

-- The SQL guard must reject a rep even when row-level security is bypassed.
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', false);
select public.test_expect_error('the SQL guard rejects a rep setting Closed Won',
  $sql$update public.opportunities set stage = 'Closed Won' where id = 'aaaaaaaa-0000-4000-8000-000000000002'::uuid$sql$);

-- ---------- finance session ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);

select public.test_expect_ok('finance records a 20000 part payment',
  $sql$select public.record_invoice_payment('bbbbbbbb-0000-4000-8000-000000000001'::uuid, 20000, '2026-12-10', 'bank_transfer', 'REF-1', 'First half')$sql$);
select public.test_expect_ok('finance reads every invoice in the company',
  $sql$select 1 from public.invoices$sql$);
select public.test_check('finance sees all five invoices',
  (select count(*) from public.invoices) = 5,
  (select count(*)::text from public.invoices));
reset role;

select public.test_check('invoice is part paid',
  (select status from public.invoices where id = 'bbbbbbbb-0000-4000-8000-000000000001') = 'part_paid'
  and (select amount_paid from public.invoices where id = 'bbbbbbbb-0000-4000-8000-000000000001') = 20000);
select public.test_check('deal moved to Closed Won with the part payment kept',
  (select stage from public.opportunities where id = 'aaaaaaaa-0000-4000-8000-000000000001') = 'Closed Won'
  and (select amount_paid from public.opportunities where id = 'aaaaaaaa-0000-4000-8000-000000000001') = 20000);
select public.test_check('payment row is stored with the recorder',
  exists (select 1 from public.payments
          where invoice_id = 'bbbbbbbb-0000-4000-8000-000000000001'
            and amount = 20000
            and recorded_by = '33333333-3333-4333-8333-333333333333'));
select public.test_check('activity note records the balance',
  exists (select 1 from public.activities
          where opportunity_id = 'aaaaaaaa-0000-4000-8000-000000000001'
            and type = 'won'
            and text like '%Balance due: 30000%'));
select public.test_check('invoice keeps paid_at empty while a balance remains',
  (select paid_at from public.invoices where id = 'bbbbbbbb-0000-4000-8000-000000000001') is null);

set role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
select public.test_expect_error('overpayment is rejected',
  $sql$select public.record_invoice_payment('bbbbbbbb-0000-4000-8000-000000000001'::uuid, 40000)$sql$);
select public.test_expect_error('an awaiting-approval invoice takes no payment',
  $sql$select public.record_invoice_payment('bbbbbbbb-0000-4000-8000-000000000004'::uuid, 500)$sql$);
select public.test_expect_error('zero payment is rejected',
  $sql$select public.record_invoice_payment('bbbbbbbb-0000-4000-8000-000000000001'::uuid, 0)$sql$);
-- Clear the cached column to prove the sum of payment rows wins.
reset role;
update public.invoices set amount_paid = 0 where id = 'bbbbbbbb-0000-4000-8000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
select public.test_expect_ok('finance records the remaining 30000',
  $sql$select public.record_invoice_payment('bbbbbbbb-0000-4000-8000-000000000001'::uuid, 30000)$sql$);

select public.test_expect_ok('finance sets a 3-month installment plan',
  $sql$select public.set_invoice_payment_terms('bbbbbbbb-0000-4000-8000-000000000002'::uuid, 'installments', '2027-01-15', 3)$sql$);
select public.test_expect_ok('finance sets a 2-month plan again (replace)',
  $sql$select public.set_invoice_payment_terms('bbbbbbbb-0000-4000-8000-000000000002'::uuid, 'installments', '2027-02-15', 2)$sql$);
select public.test_expect_ok('finance sets Net 30 terms',
  $sql$select public.set_invoice_payment_terms('bbbbbbbb-0000-4000-8000-000000000003'::uuid, 'net_30', '2027-01-20', 1)$sql$);
select public.test_expect_error('a bad payment term is rejected',
  $sql$select public.set_invoice_payment_terms('bbbbbbbb-0000-4000-8000-000000000003'::uuid, 'net_90', '2027-01-20', 1)$sql$);
select public.test_expect_ok('a tiny balance makes one-cent installments',
  $sql$select public.set_invoice_payment_terms('bbbbbbbb-0000-4000-8000-000000000005'::uuid, 'installments', '2027-01-15', 10)$sql$);
select public.test_expect_error('terms cannot be set on an unapproved invoice',
  $sql$select public.set_invoice_payment_terms('bbbbbbbb-0000-4000-8000-000000000004'::uuid, 'net_30', '2027-01-20', 1)$sql$);

select public.test_check('finance reads every payment in the company',
  (select count(*) from public.payments) = 2,
  (select count(*)::text from public.payments));
reset role;

select public.test_check('full payment marks the invoice paid',
  (select status from public.invoices where id = 'bbbbbbbb-0000-4000-8000-000000000001') = 'paid'
  and (select amount_paid from public.invoices where id = 'bbbbbbbb-0000-4000-8000-000000000001') = 50000
  and (select paid_at from public.invoices where id = 'bbbbbbbb-0000-4000-8000-000000000001') is not null);
select public.test_check('deal amount_paid is capped at the deal value',
  (select amount_paid from public.opportunities where id = 'aaaaaaaa-0000-4000-8000-000000000001') = 50000);

select public.test_check('tiny installments never make a zero row',
  (select count(*) from public.invoice_installments where invoice_id = 'bbbbbbbb-0000-4000-8000-000000000005') = 10
  and (select min(amount) from public.invoice_installments where invoice_id = 'bbbbbbbb-0000-4000-8000-000000000005') = 0.01
  and (select sum(amount) from public.invoice_installments where invoice_id = 'bbbbbbbb-0000-4000-8000-000000000005') = 0.10);
select public.test_check('the plan was replaced, not appended',
  (select count(*) from public.invoice_installments where invoice_id = 'bbbbbbbb-0000-4000-8000-000000000002') = 2);
select public.test_check('installment amounts add up to the balance',
  (select sum(amount) from public.invoice_installments where invoice_id = 'bbbbbbbb-0000-4000-8000-000000000002') = 10000);
select public.test_check('installment dates step by month',
  (select max(due_date) from public.invoice_installments where invoice_id = 'bbbbbbbb-0000-4000-8000-000000000002') = '2027-03-15');
select public.test_check('terms update the invoice due date',
  (select due_date from public.invoices where id = 'bbbbbbbb-0000-4000-8000-000000000003') = '2027-01-20'
  and (select payment_terms from public.invoices where id = 'bbbbbbbb-0000-4000-8000-000000000003') = 'net_30');

-- ---------- rep row-level security ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', false);
select public.test_check('a rep reads only invoices for its own deals',
  (select count(*) from public.invoices) = 4,
  (select string_agg(invoice_number, ',' order by invoice_number) from public.invoices));
select public.test_check('a rep reads payments on its own invoice',
  (select count(*) from public.payments) = 2,
  (select count(*)::text from public.payments));
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', false);
select public.test_check('a second rep reads only its own invoice',
  (select count(*) from public.invoices) = 1,
  (select string_agg(invoice_number, ',') from public.invoices));
select public.test_check('a second rep sees the churn on its own deal',
  (select count(*) from public.churn_records) = 1);
reset role;

-- ---------- admin churn ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
select public.test_check('an admin reads churn records',
  (select count(*) from public.churn_records) = 1);
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', false);
select public.test_check('an unrelated rep does not read churn records',
  (select count(*) from public.churn_records) = 0);
reset role;

-- ---------- an inactive admin loses manager rights ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
select public.test_expect_ok('owner deactivates the admin',
  $sql$select public.set_member_status('99999999-9999-4999-8999-999999999999'::uuid, '22222222-2222-4222-8222-222222222222'::uuid, 'inactive')$sql$);
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
select public.test_expect_error('an inactive admin cannot change roles',
  $sql$select public.set_member_role('99999999-9999-4999-8999-999999999999'::uuid, '55555555-5555-4555-8555-555555555555'::uuid, 'finance')$sql$);
reset role;

-- ---------- results ----------
select name, ok, left(coalesce(detail, ''), 70) as detail from public.test_results order by id;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from public.test_results;
