# SalesFlow

### B2B Sales Pipeline & Revenue Management SaaS

SalesFlow is a modern sales pipeline and revenue management platform designed to help sales teams manage leads, opportunities, activities, forecasts and revenue performance from one workspace.

The platform is designed for small and mid-sized businesses that need a practical sales CRM without the complexity and cost of traditional enterprise CRM platforms.

---

## Product Overview

SalesFlow provides a centralized workspace for managing the complete sales process:

**Lead → Discovery → Qualified → Proposal → Negotiation → Closed Won / Closed Lost**

The platform combines pipeline management, opportunity tracking, sales activities, revenue forecasting and sales performance analytics in a single interface.

---

## Core Features

### Sales Dashboard

* Total pipeline value
* Weighted forecast
* Open opportunities
* Closed revenue
* Win rate
* Average deal size
* Average sales cycle
* Revenue performance
* Pipeline funnel
* Monthly revenue trends

### Opportunity Management

* Create opportunities
* Edit opportunities
* Assign sales owners
* Track opportunity stages
* Track deal values
* Track probability
* Track expected close dates
* Track lead sources
* Record notes
* View opportunity history

### Pipeline Management

Supported stages:

| Stage       | Default Probability |
| ----------- | ------------------: |
| Lead        |                 10% |
| Discovery   |                 20% |
| Qualified   |                 40% |
| Proposal    |                 70% |
| Negotiation |                 85% |
| Closed Won  |                100% |
| Closed Lost |                  0% |

### Sales Performance

Sales managers can monitor:

* Individual sales performance
* Pipeline contribution
* Revenue contribution
* Opportunity ownership
* Activity levels
* Forecast performance

### Activities

SalesFlow supports activity tracking for:

* Calls
* Meetings
* Emails
* Follow-ups
* Notes
* Opportunity updates

---

# Technology Stack

SalesFlow is built around a modern web application architecture.

* **Next.js**
* **React**
* **TypeScript**
* **Tailwind CSS**
* **shadcn/ui**
* **Recharts**
* **Lucide Icons**
* **GitHub**
* **Vercel**
* **Supabase**
* **PostgreSQL**

---

# Application Architecture

The intended production architecture is:

```text
Users
  │
  ▼
SalesFlow Web Application
  │
  ├── Next.js
  ├── Authentication
  ├── Dashboard
  ├── Pipeline
  ├── Opportunities
  ├── Activities
  └── Reports
  │
  ▼
Supabase
  │
  ├── Authentication
  ├── PostgreSQL Database
  ├── Row Level Security
  └── Storage
  │
  ▼
Cloud Infrastructure
  │
  └── Vercel
```

---

# Multi-Tenant SaaS Architecture

SalesFlow is intended to support multiple companies using the same application.

Each company should have its own organization/workspace.

Example:

```text
SalesFlow
│
├── Company A
│   ├── Users
│   ├── Accounts
│   ├── Opportunities
│   ├── Activities
│   └── Reports
│
├── Company B
│   ├── Users
│   ├── Accounts
│   ├── Opportunities
│   ├── Activities
│   └── Reports
│
└── Company C
    ├── Users
    ├── Accounts
    ├── Opportunities
    ├── Activities
    └── Reports
```

Every business record should be associated with an `organization_id`.

Row Level Security should ensure that users can only access records belonging to organizations they are authorized to access.

---

# Planned Database Structure

The production database is expected to contain tables similar to:

```text
profiles
organizations
organization_members
accounts
contacts
opportunities
pipeline_stages
activities
sales_targets
subscriptions
```

Core relationships:

```text
User
 │
 ▼
Organization Membership
 │
 ▼
Organization
 │
 ├── Accounts
 ├── Contacts
 ├── Opportunities
 ├── Activities
 ├── Pipeline Stages
 └── Sales Targets
```

---

# Authentication

The production version will use Supabase Auth.

Initial authentication:

* Email/password registration
* Login
* Logout
* Password reset
* Email verification

Future authentication options may include:

* Google
* Microsoft
* Single Sign-On
* Enterprise authentication

Supabase Auth supports password, magic-link, OTP, social login and SSO options.

---

# User Roles

SalesFlow is designed to support role-based permissions.

### Owner

Full organization access.

### Admin

Manage users, organization settings and CRM data.

### Sales Manager

Manage sales representatives, opportunities, pipeline and reports.

### Sales Representative

Manage assigned opportunities, accounts, contacts and activities.

### Viewer

Read-only access to permitted information.

---

# Organization Onboarding (Phase 1)

The authenticated application uses `organizations` and `organization_members` as its tenant boundary. Existing workspaces are migrated to organizations by preserving their IDs where possible; opportunity and activity records receive the mapped `organization_id`. Existing workspace creators become active owners, and legacy `member` memberships map to `sales_rep`.

One-step onboarding collects only the company name and workspace currency (NGN by default). Company tag, country, bank/invoicing details, email configuration, and revenue targets can be changed later in Settings. Existing organization members go directly to the dashboard regardless of optional settings.

The onboarding and Settings writes use the `save_organization_setup` security-definer RPC. Organization setup changes are recorded in `audit_log`. Organization RLS is active, and CRM access is scoped by organization membership and sales-rep ownership policies.

Before using this phase against a hosted database, run the current `supabase/schema.sql` in the Supabase SQL Editor. The migration aborts if it finds unmapped records, duplicate active organization memberships, organizations without an active owner, or conflicting tags; resolve those rows before rerunning it. Do not apply an earlier copy of the schema.

Current role values are `owner`, `sales_rep`, `admin`, `sales_manager`, and `viewer`. Only `owner` and `sales_rep` are used by the new organization flow; the other existing roles are preserved for later phases.

## Phase 1 — Forecast, CRM, and import

Implemented in the application:

* Forecasts use the organization's configured monthly, quarterly, or annual target period and only include open deals whose expected close dates fall within that period.
* Pipeline attention identifies stale deals, missing activity, and overdue next steps.
* CSV imports support column mapping, validation, duplicate review, per-row results, and downloadable failed rows with their original data for correction and retry.
* Organization-scoped accounts and contacts link to opportunities while retaining the legacy company/contact text fields.

Database prerequisite: apply `supabase/patch-03-accounts-contacts.sql` after `supabase/schema.sql` to add the accounts/contacts tables, organization-safe relationships, and legacy-data backfill. The patch is additive and is not applied automatically. Run the SQL regression checks in `supabase/tests/phase6-tests.sql` after applying it.

## Outbound email

Team invitations always use the platform `RESEND_API_KEY` / `RESEND_FROM`. Direct customer and deal emails use the organization's Custom SMTP or Custom Resend configuration in Settings → Email. Run `supabase/schema.sql`, then `supabase/patch-03-accounts-contacts.sql`, then `supabase/patch-08-email-outbound.sql` in the Supabase SQL Editor. Patch 03 adds the account/contact tables and opportunity link columns; patch 08 adds activity metadata and activity link columns. Both patches reload PostgREST's schema cache. If opportunity linking reports a missing column, apply or rerun patch 03; if activity logging reports a missing `metadata`, `account_id`, or `contact_id` column, apply or rerun patch 08. If patch 08 reports missing prerequisites, run the first two scripts in that order before retrying it. Set `EMAIL_CONFIG_ENCRYPTION_KEY` to a server-only secret of at least 32 characters in every deployment environment; it encrypts saved SMTP passwords and organization Resend keys. The patch clears legacy plaintext SMTP passwords, which must be re-entered in Settings.

## Invoice, payment, and churn workflows

The pipeline includes an `Invoiced` stage immediately after Proposal. Moving a deal into Invoiced opens its invoice form. Sales reps submit invoices for owner approval; owners can create invoices that are approved immediately. Once approved, the creator can open an email draft or WhatsApp message for the client. Closed Won deals track total deal value, recorded payments, balance, installment cadence, installment amount, and next due date. The owner-only Churn view summarizes departures and outstanding balances; reps and owners can record churn from opportunity details.

Database prerequisite: after `supabase/schema.sql` and `supabase/patch-03-accounts-contacts.sql`, apply `supabase/patch-04-invoices-payments-churn.sql` in the Supabase SQL Editor. This adds the Invoiced stage constraint, payment columns, invoice and churn tables, organization/owner scoped RLS, and the restricted invoice-delivery RPC. The application cannot save invoice, payment, or churn records until this patch is applied to the hosted database. Existing Closed Won rows remain without an assumed amount-paid value so their historic cash receipts are not fabricated; record payments in the deal details to populate the cash-received dashboard metric.

The global Create menu in the dashboard top bar is the single entry point for new opportunities and follow-ups.

The reporting-period tabs on revenue charts select the chart's date range; the forecast target window always comes from the configured target period. Pipeline date filters and CSV export follow the filters currently shown in the pipeline.

---

# Team Management & Invitations (Phase 2)

## Roles

| Role | Who | Access |
| --- | --- | --- |
| `owner` | Super admin; the organization's first user | Full org data, Team page, invitations, member management |
| `sales_rep` | Invited sub-user | Only their own opportunities, activities and personal target |
| `admin` / `sales_manager` / `viewer` | Reserved for later phases | Present in the schema, currently unused |

## Rules enforced in Postgres (never UI-only)

* Every business table carries `organization_id`; RLS scopes every query to the caller's organization.
* One active organization per user (`organization_members_one_active_org_per_user_uidx`).
* An organization can never lose its last active owner — enforced by the `set_member_status` RPC **and** the `organization_members_last_owner_guard` trigger (which also blocks direct/service-role writes).
* `opportunities.owner_id` and `created_by` are filled by the `opportunities_ownership_guard` trigger. `organization_id` and `created_by` are immutable, `owner_id` cannot be cleared, and only an owner may reassign `owner_id`. The legacy `owner` display text is kept in sync automatically.
* Invitations: a raw 32-byte token is **never stored** — only its SHA-256 hash (`invitations.token_hash`). One pending invitation per `(organization, email)`. The role is always read from the invitation row (`role = 'sales_rep'` is a CHECK constraint); it never comes from the client. Clients have SELECT-only access; all writes go through server routes or RPCs.
* `accept_invitation(raw_token)` (SECURITY DEFINER) locks the row with `SELECT ... FOR UPDATE`, then validates: status `pending`, not expired, `auth.jwt()` email equals the invited email, and no active membership in another organization. It then atomically creates the membership (role from the row), creates the personal `sales_targets` row, marks the invitation accepted and writes `audit_log`. Re-accepting as the same user is idempotent; any other user is rejected by the email check, so a used token cannot grant access twice. Two simultaneous accepts serialize on the row lock — exactly one succeeds.
* Deactivating a member revokes access immediately (all RLS helper functions require `status = 'active'`). Their records stay; they can be reactivated later.
* Rate limits: 20 invitations per organization per hour; 1 initial send + 3 resends per invitation. Every resend rotates the token, so the previous link dies instantly.

## Server routes (the only service-role consumers)

| Route | Purpose |
| --- | --- |
| `POST /api/team/invite` | Verify caller is an active owner, create + email the invitation |
| `POST /api/team/resend` | Rotate token, extend expiry by 3 hours, re-email (max 3 resends) |
| `POST /api/team/revoke` | Kill a pending invitation immediately |
| `GET /api/invite/lookup?token=` | Public token validation for the `/accept-invite` screen |
| `GET/PUT /api/organization/email` | Owner-only outbound provider configuration; returns no secret values |
| `POST /api/organization/email/test` | Send a live test email through the saved organization provider |
| `GET /api/email/status` | Check whether the organization can send direct email |
| `POST /api/email/send` | Send a direct customer/deal email and record workspace activity |

## Environment variables

| Variable | Where | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | client + server | existing |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | client + server | existing |
| `SUPABASE_SERVICE_ROLE_KEY` | **server only** — never `NEXT_PUBLIC_` | used by the routes above; each route verifies the caller is an active owner first |
| `SITE_URL` | server | base URL for invitation links (e.g. `https://sales-flow-ruby.vercel.app`) |
| `RESEND_API_KEY` | server | invitation email delivery (optional in local dev — the accept link is returned in the API response instead) |
| `RESEND_FROM` | server (optional) | sender identity; defaults to `SalesFlow <onboarding@resend.dev>` (Resend test sender — configure a real verified domain for production) |
| `EMAIL_CONFIG_ENCRYPTION_KEY` | **server only** | at least 32 characters; encrypts organization SMTP passwords and Resend API keys at rest |

## Manual setup checklist

1. **Email deliverability**: Configure the platform Resend sender for invitations. Organizations configure their own verified Resend sender or SMTP server in Settings → Email for customer messages.
2. **Env vars** on Vercel *and* locally in `.env.local`: `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `EMAIL_CONFIG_ENCRYPTION_KEY`, `SITE_URL`, and `RESEND_FROM`.
3. **Supabase Auth → URL Configuration**: add `http://localhost:3000/accept-invite` and `https://your-domain/accept-invite` as redirect URLs so email confirmation returns users to the invitation with the same token.
4. **Scheduled cleanup**: set `CRON_SECRET` in Vercel. The schedule in `vercel.json` calls `/api/cron/cleanup` nightly at 02:00 UTC to expire stale invitations and purge expired soft deletes. On other hosting, schedule both cleanup RPCs directly.
5. **Run the tests**: `supabase/tests/phase2-tests.sql` in the SQL Editor (expect `ALL PHASE 2 TESTS PASSED`). Run the invitation API suite against a fixed local server with `SALESFLOW_BASE_URL=http://127.0.0.1:3000 npm run test:api`; set `TEST_OWNER_TOKEN` and `TEST_ORG_ID` to enable the state-changing invitation flows. Remote testing requires `ALLOW_REMOTE_API_TESTS=1` and must target a non-production QA project.
6. **Two-tab concurrency check**: open the same accept link in two browsers signed in as the invited user — exactly one accept should succeed; the other sees an idempotent success or an "already been used" error.

## Phase 3 — Sub-user dashboard (member-scoped RLS)

Visibility matrix, all enforced by Postgres policies (never UI-only):

| Data | `owner` | `sales_rep` |
| --- | --- | --- |
| Opportunities (SELECT/UPDATE) | whole organization | only rows where `owner_id = auth.uid()` |
| Opportunities (INSERT) | any owner in the org | only deals they own (trigger defaults `owner_id`/`created_by` to the caller) |
| Opportunities (DELETE) | direct, instantly | **no policy** — Phase 5 adds the deletion-request flow |
| Activities (SELECT/INSERT) | whole organization | only activities on opportunities they own (`owns_opportunity` helper) |
| Activities (UPDATE/DELETE) | yes | no |
| `sales_targets` (personal target) | all org rows | own row only |
| `next_step` / `due_date` on activities | read/write | write on own deals; drives reminders |

* `owns_opportunity(opportunity_id, organization_id)` is `SECURITY DEFINER` so policy subqueries never recurse through `opportunities` RLS.
* The `opportunities_ownership_guard` trigger still blocks sub-users from changing `organization_id`, `created_by` or `owner_id` (defense in depth on top of RLS `WITH CHECK`).
* The dashboard scopes sub-user queries with an explicit `owner_id = userId` filter (RLS enforces the same rule server-side), renders a **Personal target** progress card on Overview, logs optional **next step + due date** with each activity, folds due/overdue reminders into the Tasks view, and hides all Delete actions for non-owners.
* Deactivating a sub-user removes access to deals, activities and targets immediately (verified by test 18).

**Run order in the SQL Editor:** `patch-01-targets-relax.sql` → `patch-02-accept-invitation.sql` → `fix-legacy-notnull.sql` → `schema.sql` (full, or at minimum the `PHASE 3` section) → `tests/phase2-tests.sql` → `tests/phase3-tests.sql` (expect `ALL PHASE 3 TESTS PASSED`). The patches use `$patch$`/`$func$` tags so the SQL Editor's dollar-quote parser never aborts the run. `fix-legacy-notnull.sql` heals legacy shapes like `activities.activity_type NOT NULL` (23502 errors) and sweeps every business table for other NOT-NULL-no-default columns the app never supplies; its final query must return **zero rows**.

---

## Phase 4 — Reassignment (owner only, history preserved)

Two `SECURITY DEFINER` RPCs, both audit-logged and race-safe (`SELECT ... FOR UPDATE` on each deal row):

* `reassign_opportunity(opportunity_id, new_owner_id)` — owner-only. Idempotent: reassigning to the current owner is a no-op with no duplicate history. Verifies the new owner is an **active member** of the same organization.
* `bulk_reassign(from_user_id, to_user_id)` — owner-only, scoped to the source member's organization. Moves every **open** deal (stage not `Closed Won`/`Closed Lost`); closed deals keep their owner so closed-revenue history stays accurate. Returns the number of deals moved.

Both write:

1. An `opportunity_history` row (`old_owner_id`, `new_owner_id`, `actor_id`) — append-only, never updated or deleted. `opportunity_history` RLS: owners read their org's history; sub-users read rows where they were the old or new owner.
2. An in-app notification activity (`Reassigned to you: …`) on the deal, visible to the new owner in their existing activity feed and timeline.
3. An `audit_log` entry (`opportunity.reassigned` / `opportunity.bulk_reassigned`).

UI: owners get a **Reassign to** picker in the opportunity detail drawer (member list from `profiles`, self filtered out), and a **Reassign N deal(s)** offer appears next to **Reactivate** for a deactivated member who still owns open deals (the bulk-reassign dialog includes a member picker). Closed-deal history is preserved by design — the dialog says so.

**Run order in the SQL Editor:** `schema.sql` (contains the `PHASE 4` section) → `tests/phase4-tests.sql` (expect `ALL PHASE 4 TESTS PASSED`).

---

## Phase 5 — Deletion rules (soft delete + owner approval)

Soft delete only — no `DELETE` policy for sub-users. All deletion paths are `SECURITY DEFINER` RPCs, audit-logged:

* `soft_delete_opportunity(opportunity_id, reason)` — **owner only**, instant, no approval. Reason required (3–500 chars). Supersedes any pending deletion request for the same deal (marked *rejected > "Superseded by direct owner deletion"*).
* `request_deletion(opportunity_id, reason)` — **sub-user only**, and only for deals they created **and** currently own. One open request per opportunity (partial unique index; races fail safely).
* `approve_deletion_request(request_id, comment?)` — owner only; marks the request approved and soft-deletes the deal atomically.
* `reject_deletion_request(request_id, comment)` — owner only; **comment required** (≥3 chars); the deal returns to normal.
* `restore_opportunity(opportunity_id)` — owner only, inside the **30-day** window; clears the markers and audits `opportunity.restored`.
* `purge_expired_soft_deletes()` — scheduled job (pg_cron or Vercel Cron calling a service-role route); hard-deletes rows with `deleted_at` older than 30 days and logs `opportunity.purged`.

`deletion_requests` RLS: owners read org-wide; sub-users read their own requests. All writes go through the RPCs — no client insert/update grants. Opportunities RLS: the sub-user policy now includes `deleted_at is null`, so soft-deleted rows vanish immediately for reps (out of their dashboards, kanban and metrics); owners intentionally still see them for the restore queue.

UI: owner delete dialogs require a reason; sub-users get a **Request deletion** action (on deals they created and own) and their deals show a **Deletion pending** badge while a request is open; owners get an **Approvals** nav item (badge = pending count) with the queue, a **Deleted deals** list with one-click **Restore** (days-left countdown), and the recently-reviewed trail. Deletion requests load with the workspace (RLS narrows rows automatically).

**Run order in the SQL Editor:** `schema.sql` (contains the `PHASE 5` section) → `tests/phase5-tests.sql` (expect `ALL PHASE 5 TESTS PASSED`).

**Scheduled job:** run `select purge_expired_soft_deletes();` nightly — same pg_cron / Vercel Cron entry as `expire_stale_invitations()`.

## Supabase linter — accepted warnings & fixes

Run `supabase/fix-linter-grants.sql` once (idempotent) to clear the fixable findings. What remains is intentional:

| Lint | Status | Rationale |
| --- | --- | --- |
| `anon_security_definer_function_executable` (0028) | **fixed** | Trigger functions (`enforce_active_owner_exists`, `enforce_opportunity_ownership`, `handle_new_user`) had the PUBLIC default EXECUTE grant. `fix-linter-grants.sql` revokes it — triggers still fire (EXECUTE is checked at `CREATE TRIGGER` time, not at fire time). Verification query A in the patch must return **zero rows**. |
| `authenticated_..._executable` on cron jobs | **fixed** | `expire_stale_invitations()` / `purge_expired_soft_deletes()` are service-role only (cron + server routes). |
| `authenticated_..._executable` on guarded RPCs (0029) | **accepted** | `accept_invitation`, `save_organization_setup`, `set_member_status`, `reassign_opportunity`, `bulk_reassign`, `request_deletion`, `soft_delete_opportunity`, `approve/reject_deletion_request`, `restore_opportunity`, `is_organization_member/owner`, `owns_opportunity`, `is_organization_tag_available` are SECURITY DEFINER **by design**: each validates `auth.uid()` and (for owner actions) active-owner status inside the function body. Moving them to service-role routes would add a round-trip without reducing capability — the linter simply cannot see in-function checks. |
| Legacy `create_organization` / `is_org_member` | **dropped** | Superseded by `save_organization_setup` / `is_organization_member`; zero references in the codebase. |
| `rls_enabled_no_policy` on `workspaces` / `workspace_members` | **accepted (INFO)** | Legacy migration-only tables with RLS on and zero policies = deny-all to clients (stricter than needed); `revoke all ... from anon, authenticated` also applies. They exist solely to migrate old data into organizations. |
| `auth_leaked_password_protection` | **dashboard toggle** | Supabase Dashboard → Authentication → Settings → enable *Leaked password protection* (checks HaveIBeenPwned). Requires the paid plan on some tiers; otherwise choose a strong password policy. |
| `auth_rls_initplan` (0003) | **fixed** | Every RLS policy now wraps `auth.uid()` in `(select auth.uid())` so it is evaluated once per query instead of per row (`fix-perf-lints.sql` + schema.sql). |
| `multiple_permissive_policies` (0006) | **fixed (security)** | The legacy combined `opportunities_sales_rep_access` / `activities_sales_rep_access` `FOR ALL` policies overlapped the per-command set — and because permissive policies OR together, they **also granted sub-users DELETE on their own deals**, bypassing the Phase 5 approval flow. Dropped everywhere; the per-command policies carry the sub-user scope and the `deleted_at is null` semantics. |
| `duplicate_index` (0009) / `unused_index` (0005) | **fixed** | Legacy `idx_*` duplicates and the unused stage/close-date indexes are dropped; canonical schema names kept. Young canonical indexes flagged "unused" (e.g. `opportunity_history_*`) are kept deliberately — the usage-stats window is too short to judge them. |
| `unindexed_foreign_keys` (0001) | **partial** | Added `audit_log_organization_id_idx` (owner audit feed). The remaining INFO findings are accepted: legacy tables (`workspaces`, `contacts`, `accounts`) and actor/owner-id FKs the app never filters, joins or cascades on. |

---

# Development

## Requirements

Recommended development environment:

* Node.js
* npm
* Git
* GitHub account
* Supabase account
* Vercel account

---

## Install

Clone the repository:

```bash
git clone https://github.com/PhantomX-88/Sales-Flow.git
```

Move into the project:

```bash
cd Sales-Flow
```

Install dependencies:

```bash
npm install
```

Run the development server:

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

---

# Environment Variables

Create a local environment file:

```text
.env.local
```

Example:

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
```

Never commit `.env.local` or secret credentials to GitHub.

Supabase's current Next.js documentation uses these environment variables for the browser-side project URL and publishable key.

## Supabase Setup

1. Create a Supabase project and copy its project URL and publishable key into `.env.local`.
2. Open the Supabase SQL Editor and run the entire [`supabase/schema.sql`](supabase/schema.sql) file. It creates the workspace RPC and refreshes the API schema cache. If you ran an older version already, run the current file again.
   Existing deployments with the "Could not find the function ... in the schema cache" onboarding error must also run [`supabase/patch-12-onboarding-rpc.sql`](supabase/patch-12-onboarding-rpc.sql). It recreates the exact 24-parameter onboarding RPC, restores authenticated execute access, and sends PostgREST a schema reload notification.
   Existing deployments that are not rerunning the full schema should apply [`supabase/patch-09-workspace-activity-and-duplicate-check.sql`](supabase/patch-09-workspace-activity-and-duplicate-check.sql) after the schema. It records activity authors for the admin feed and provides the organization-scoped duplicate check used by deal creation and import review.
7. Outbound SMTP connections require SSL/TLS or STARTTLS and SMTP hosts must resolve only to public IP addresses. Private-network SMTP servers are not supported.
3. In Authentication settings, choose whether new accounts must confirm their email address. If confirmation is enabled, users confirm their email before signing in.
4. In **Authentication → URL Configuration**, set the Site URL to your deployed app URL and add these Redirect URLs:
  - `http://localhost:3000/reset-password` for local development.
  - `https://your-deployed-domain/reset-password` for production, replacing the domain with your Vercel domain.
5. Start the app with `npm run dev`, create an account, and complete the workspace setup screen.
6. For Vercel, add the same two `NEXT_PUBLIC_*` variables to the production environment before deploying.

The publishable key is safe for browser use because Row Level Security protects the tables. Never put a service-role key in `.env.local` or client code.

---

# Production Deployment

SalesFlow is intended to be deployed using:

```text
GitHub
   ↓
Vercel
   ↓
Production Next.js Application
   ↓
Supabase
   ↓
PostgreSQL + Authentication
```

Every push to the production branch can trigger a new deployment through the GitHub/Vercel integration.

---

# Data Strategy

Supabase is the only application data source. Authentication uses Supabase Auth, while workspaces, members, opportunities and activities are stored in Postgres. Row Level Security scopes every query and mutation to the authenticated user's workspace.

The former bundled `sales-data.json` demo dataset has been removed. New workspaces start empty and users add their own opportunities.

Production data should include:

* Organizations
* Users
* Accounts
* Contacts
* Opportunities
* Activities
* Pipeline stages
* Sales targets
* Forecast data
* Subscription information

The application should not depend on a local JSON file for production CRM data.

---

# Security

SalesFlow must follow these principles:

* Never commit secrets
* Use environment variables
* Enable Supabase Row Level Security
* Enforce organization-level data isolation
* Validate user permissions server-side
* Protect authenticated routes
* Validate user input
* Use secure authentication sessions
* Avoid exposing service-role credentials to the browser

Supabase recommends reviewing Row Level Security policies before putting an application using real user data into production.

---

# Responsive Design

SalesFlow is designed to provide the same core product experience across:

* Desktop
* Laptop
* Tablet
* Mobile

The interface should adapt to the available screen size without creating completely separate versions of the application.

---

# Product Roadmap

> **Verification note:** Checked items were verified against the codebase and `supabase/schema.sql`. Phases 3–5 progressed ahead of Phase 2 because the prototype was migrated to Supabase before hosting was set up. "Roles and permissions" remains open: all five role values exist, but CRM access is currently owner-only until the sub-user permission phase ships. External steps (Supabase project creation, Vercel deployment) are checked only when confirmed.

## Phase 1 - Code Ownership

* [x] Build application
* [x] Export application
* [x] Create GitHub repository
* [x] Push application to GitHub

## Phase 2 - Production Hosting

* [ ] Connect GitHub to Vercel
* [ ] Deploy production application
* [ ] Configure environment variables
* [ ] Configure production domain
* [ ] Test production build

## Phase 3 - Cloud Database

* [ ] Create Supabase project
* [x] Create production PostgreSQL schema
* [x] Configure Row Level Security
* [x] Connect application to Supabase
* [x] Replace local/mock data

## Phase 4 - Authentication

* [x] Registration
* [x] Login
* [x] Logout
* [x] Password reset
* [x] Email verification
* [x] Protected routes

## Phase 5 - Multi-Tenant SaaS

* [x] Organizations
* [x] Organization members
* [ ] Roles and permissions
* [x] Organization-level data isolation
* [x] Team management

## Phase 6 - Commercial SaaS

* [ ] Free plan
* [ ] Business plan
* [ ] Pro/advanced plan
* [ ] Subscription management
* [ ] Payment processing
* [ ] Usage limits
* [ ] Upgrade/downgrade flows

## Phase 7 - Growth

* [ ] Custom domains
* [ ] Email notifications
* [ ] Sales automation
* [ ] CRM integrations
* [ ] WhatsApp integrations
* [ ] Reporting
* [ ] AI sales assistant
* [ ] Advanced forecasting
* [ ] API
* [ ] Webhooks

---

# Product Principle

SalesFlow should remain:

**Simple enough for a small sales team.**

**Powerful enough for a growing business.**

**Affordable enough to replace spreadsheets and expensive CRM platforms.**

The long-term objective is to provide an accessible sales operating system for small and mid-sized businesses.

---

# Repository

GitHub:

https://github.com/PhantomX-88/Sales-Flow

---

# Status

**Current Status:** Development / Production Migration

The application is being migrated from a prototype environment into a production-ready multi-tenant SaaS architecture.

---

# Maintainer

SalesFlow

Built for modern B2B sales teams.
