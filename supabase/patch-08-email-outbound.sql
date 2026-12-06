-- Organization outbound email settings. Secret values in email_settings are
-- AES-256-GCM ciphertext produced by the application server.
-- Prerequisites: schema.sql and patch-03-accounts-contacts.sql.
-- Check them before changing any tables so a missing prerequisite fails with
-- an actionable message instead of a relation-not-found error mid-patch.
do $email_outbound_prerequisites$
begin
  if to_regclass('public.organizations') is null
    or to_regclass('public.activities') is null
    or to_regclass('public.accounts') is null
    or to_regclass('public.contacts') is null
  then
    raise exception 'Email outbound migration prerequisites are missing. Run supabase/schema.sql, then supabase/patch-03-accounts-contacts.sql, and retry this patch.';
  end if;
end
$email_outbound_prerequisites$;

alter table public.organizations
  add column if not exists email_settings jsonb not null default '{}'::jsonb,
  add column if not exists smtp_password text;

alter table public.activities
  add column if not exists account_id uuid references public.accounts(id) on delete set null,
  add column if not exists contact_id uuid references public.contacts(id) on delete set null,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

alter table public.accounts
  add column if not exists last_contacted_at timestamptz;

alter table public.contacts
  add column if not exists last_contacted_at timestamptz;

create index if not exists activities_org_account_created_idx
  on public.activities (organization_id, account_id, created_at desc)
  where account_id is not null;

create index if not exists activities_org_contact_created_idx
  on public.activities (organization_id, contact_id, created_at desc)
  where contact_id is not null;

-- Older SMTP passwords were stored as plaintext. They cannot be safely
-- migrated without the server encryption key, so require re-entry in Settings.
update public.organizations
set smtp_password = null
where smtp_password is not null;

create or replace function public.clear_legacy_smtp_password()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.smtp_password := null;
  return new;
end;
$$;

revoke all on function public.clear_legacy_smtp_password() from public, anon, authenticated;

drop trigger if exists organizations_clear_legacy_smtp_password on public.organizations;
create trigger organizations_clear_legacy_smtp_password
before insert or update on public.organizations
for each row execute function public.clear_legacy_smtp_password();

notify pgrst, 'reload schema';
