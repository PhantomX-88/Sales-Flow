-- PATCH 12 — Restore and reload the organization onboarding RPC
-- Apply this migration in the Supabase SQL Editor, then retry workspace creation.

drop function if exists public.save_organization_setup(uuid, text, text, text, text, integer, numeric, text, text, integer, numeric, text, text[], text, text, text, text, text, text, text, boolean);
drop function if exists public.save_organization_setup(uuid, text, text, text, text, integer, numeric, text, text, integer, numeric, text, text[], text, text, text, text, text, text, integer, text, text, text, boolean);
drop function if exists public.save_organization_setup(uuid, text, text, text, text, integer, numeric, text, text, integer, numeric, text, text[], text, text, text, text, text, text, integer, text, text, text, boolean);

create or replace function public.save_organization_setup(
  setup_organization_id uuid,
  setup_name text,
  setup_tag text,
  setup_industry text,
  setup_country text,
  setup_expected_sub_users integer,
  setup_revenue_target numeric,
  setup_currency text,
  setup_target_period text,
  setup_expected_transactions_per_month integer,
  setup_average_deal_size numeric,
  setup_team_type text,
  setup_enabled_features text[],
  setup_bank_name text,
  setup_bank_account_name text,
  setup_bank_account_number text,
  setup_bank_payment_notes text,
  setup_email_provider text,
  setup_smtp_host text,
  setup_smtp_port integer,
  setup_smtp_user text,
  setup_smtp_password text,
  setup_smtp_from text,
  setup_smtp_secure boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  saved_organization_id uuid;
  organization_slug text;
  setup_action text;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if setup_name is null or char_length(trim(setup_name)) not between 1 and 120 then
    raise exception 'Company name must be between 1 and 120 characters.';
  end if;
  if not public.is_organization_tag_available(setup_tag, setup_organization_id) then
    raise exception 'Company tag must be available and contain 3-20 lowercase letters, numbers, or hyphens.';
  end if;
  if setup_currency not in ('NGN', 'USD') then raise exception 'Currency must be NGN or USD.'; end if;
  if setup_target_period not in ('monthly', 'quarterly', 'annual') then raise exception 'Invalid target period.'; end if;
  if setup_team_type not in ('field', 'inside', 'agency') then raise exception 'Invalid team type.'; end if;
  if setup_email_provider not in ('resend', 'smtp') then raise exception 'Email provider must be resend or smtp.'; end if;
  if setup_email_provider = 'smtp' then
    if setup_smtp_host is null or trim(setup_smtp_host) = '' then raise exception 'SMTP host is required when using custom SMTP.'; end if;
    if setup_smtp_port is null or setup_smtp_port <= 0 or setup_smtp_port > 65535 then raise exception 'SMTP port must be between 1 and 65535.'; end if;
    if setup_smtp_user is null or trim(setup_smtp_user) = '' then raise exception 'SMTP username is required when using custom SMTP.'; end if;
    if setup_smtp_password is null or trim(setup_smtp_password) = '' then raise exception 'SMTP password is required when using custom SMTP.'; end if;
    if setup_smtp_from is null or trim(setup_smtp_from) = '' then raise exception 'SMTP from address is required when using custom SMTP.'; end if;
  end if;
  if nullif(trim(coalesce(setup_bank_account_number, '')), '') is not null
    and trim(setup_bank_account_number) !~ '^[0-9]{10}$' then
    raise exception 'Bank account number must contain exactly 10 digits.';
  end if;
  if setup_expected_sub_users < 0 or setup_revenue_target < 0
    or setup_expected_transactions_per_month < 0 or setup_average_deal_size < 0 then
    raise exception 'Expected users, targets, transactions, and average deal size must be non-negative.';
  end if;
  if exists (
    select 1 from unnest(coalesce(setup_enabled_features, '{}')) as feature
    where feature not in ('email-whatsapp', 'quotes-proforma', 'payment-tracking', 'ai-follow-up')
  ) then
    raise exception 'Unknown organization feature.';
  end if;

  if setup_organization_id is null then
    if exists (
      select 1 from public.organization_members
      where user_id = auth.uid() and status = 'active'
    ) then
      raise exception 'You already belong to an active organization.';
    end if;
    saved_organization_id := gen_random_uuid();
    organization_slug := coalesce(
      nullif(trim(both '-' from regexp_replace(lower(trim(setup_name)), '[^a-z0-9]+', '-', 'g')), ''),
      'org'
    ) || '-' || replace(saved_organization_id::text, '-', '');
    insert into public.organizations (
      id, name, slug, tag, industry, country, expected_sub_users, revenue_target, currency,
      target_period, expected_transactions_per_month, average_deal_size, team_type,
      enabled_features, bank_name, bank_account_name, bank_account_number, bank_payment_notes,
      email_provider, smtp_host, smtp_port, smtp_user, smtp_password, smtp_from, smtp_secure,
      onboarding_completed, created_by
    ) values (
      saved_organization_id, trim(setup_name), organization_slug, setup_tag,
      trim(setup_industry), trim(setup_country),
      setup_expected_sub_users, setup_revenue_target, setup_currency, setup_target_period,
      setup_expected_transactions_per_month, setup_average_deal_size, setup_team_type,
      coalesce(setup_enabled_features, '{}'), nullif(trim(setup_bank_name), ''),
      nullif(trim(setup_bank_account_name), ''), nullif(trim(setup_bank_account_number), ''),
      nullif(trim(setup_bank_payment_notes), ''),
      setup_email_provider, setup_smtp_host, setup_smtp_port, setup_smtp_user, setup_smtp_password, setup_smtp_from, setup_smtp_secure,
      true, auth.uid()
    );
    insert into public.organization_members (organization_id, user_id, role, status)
    values (saved_organization_id, auth.uid(), 'owner', 'active');
    setup_action := 'organization.created';
  else
    if not public.is_organization_owner(setup_organization_id) then
      raise exception 'Only an active organization owner can update organization settings.';
    end if;
    update public.organizations
    set name = trim(setup_name),
        tag = setup_tag,
        industry = trim(setup_industry),
        country = trim(setup_country),
        expected_sub_users = setup_expected_sub_users,
        revenue_target = setup_revenue_target,
        currency = setup_currency,
        target_period = setup_target_period,
        expected_transactions_per_month = setup_expected_transactions_per_month,
        average_deal_size = setup_average_deal_size,
        team_type = setup_team_type,
        enabled_features = coalesce(setup_enabled_features, '{}'),
        bank_name = nullif(trim(setup_bank_name), ''),
        bank_account_name = nullif(trim(setup_bank_account_name), ''),
        bank_account_number = nullif(trim(setup_bank_account_number), ''),
        bank_payment_notes = nullif(trim(setup_bank_payment_notes), ''),
        email_provider = setup_email_provider,
        smtp_host = nullif(trim(setup_smtp_host), ''),
        smtp_port = setup_smtp_port,
        smtp_user = nullif(trim(setup_smtp_user), ''),
        smtp_password = nullif(trim(setup_smtp_password), ''),
        smtp_from = nullif(trim(setup_smtp_from), ''),
        smtp_secure = setup_smtp_secure,
        onboarding_completed = true,
        updated_at = now()
    where id = setup_organization_id;
    saved_organization_id := setup_organization_id;
    setup_action := 'organization.settings_updated';
  end if;

  insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, metadata)
  values (
    saved_organization_id,
    auth.uid(),
    setup_action,
    'organization',
    saved_organization_id,
    jsonb_build_object('name', trim(setup_name), 'tag', setup_tag)
  );
  return saved_organization_id;
end;
$$;

revoke all on function public.save_organization_setup(uuid, text, text, text, text, integer, numeric, text, text, integer, numeric, text, text[], text, text, text, text, text, text, integer, text, text, text, boolean) from public, anon;
grant execute on function public.save_organization_setup(uuid, text, text, text, text, integer, numeric, text, text, integer, numeric, text, text[], text, text, text, text, text, text, integer, text, text, text, boolean) to authenticated;

notify pgrst, 'reload schema';
