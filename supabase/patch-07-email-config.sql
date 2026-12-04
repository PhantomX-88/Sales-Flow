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

-- Note: SMTP password is stored in plaintext in the database.
-- In production, consider using a secret manager or encrypted column.
-- For now, access is restricted to organization owners only via RLS.