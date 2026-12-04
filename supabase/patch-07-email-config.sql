-- ============================================================
-- PATCH 07 — Organization email configuration (SMTP support)
-- ============================================================
-- Adds email_provider, smtp_host, smtp_port, smtp_user, smtp_password,
-- smtp_from, smtp_secure columns to the organizations table.
-- Default email_provider is 'resend' for backward compatibility.
-- ============================================================

-- Add email configuration columns to organizations
alter table public.organizations
  add column if not exists email_provider text not null default 'resend'
    check (email_provider in ('resend', 'smtp')),
  add column if not exists smtp_host text,
  add column if not exists smtp_port integer,
  add column if not exists smtp_user text,
  add column if not exists smtp_password text,
  add column if not exists smtp_from text,
  add column if not exists smtp_secure boolean not null default true;

-- Update the save_organization_setup function signature to include email config
-- This is handled in schema.sql - run schema.sql after this patch to get the updated function

-- Legacy fields are retained for schema compatibility. Apply
-- patch-08-email-outbound.sql to clear the old plaintext password and store
-- new organization credentials encrypted in email_settings.