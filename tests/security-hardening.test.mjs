import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const { buildCsv } = require("../lib/utils.ts");
const { resolveSiteUrl } = require("../lib/server/mailer.ts");
const { canEmailOpportunity } = require("../lib/server/auth.ts");
const { scopeCustomerRecords } = require("../lib/metrics.ts");
const { normalizeIdentityEmail, normalizeIdentityText } = require("../lib/identity.ts");
const { getAuthenticatedDestination } = require("../lib/auth-routing.ts");
const { generatePortalToken, hashPortalToken } = require("../lib/server/tokens.ts");

test("CSV exports neutralize formula-like strings and preserve numeric values", () => {
  assert.equal(
    buildCsv([["=1+1", "plain text", -42], ["\t@SUM(A1:A2)", " +1", 0]]),
    "'=1+1,plain text,-42\n'\t@SUM(A1:A2),' +1,0",
  );
});

test("payment portal tokens are URL-safe and only a SHA-256 digest is persisted", () => {
  const rawToken = generatePortalToken();
  const tokenHash = hashPortalToken(rawToken);

  assert.match(rawToken, /^[A-Za-z0-9_-]{43}$/);
  assert.match(tokenHash, /^[0-9a-f]{64}$/);
  assert.notEqual(tokenHash, rawToken);
});

test("payment portal migration keeps direct token-table access revoked", () => {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const migration = readFileSync(
    path.join(testDir, "..", "supabase", "patch-16-installments-portal-entitlements.sql"),
    "utf8",
  );
  assert.match(migration, /token_hash = encode\(digest\(p_token, 'sha256'\), 'hex'\)/);
  assert.match(migration, /revoke all on public\.portal_links from public, anon, authenticated/i);
  assert.match(migration, /create or replace function public\.get_public_payment_portal/);
  assert.match(migration, /grant execute on function public\.get_public_payment_portal\(text\) to anon, authenticated, service_role/i);
  assert.doesNotMatch(migration, /'notes', opp\.notes/);
});

test("configured production invitation origin ignores the request Origin header", () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousSiteUrl = process.env.SITE_URL;
  process.env.NODE_ENV = "production";
  process.env.SITE_URL = "https://sales.example.com/";

  try {
    const request = new Request("https://sales.example.com/api/team/invite", {
      headers: { origin: "https://attacker.example" },
    });
    assert.equal(resolveSiteUrl(request), "https://sales.example.com");
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousSiteUrl === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = previousSiteUrl;
  }
});

test("production invitations fail closed when SITE_URL is missing or unsafe", () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousSiteUrl = process.env.SITE_URL;
  process.env.NODE_ENV = "production";

  try {
    delete process.env.SITE_URL;
    assert.throws(() => resolveSiteUrl(new Request("https://sales.example.com")), /SITE_URL must be configured/);

    process.env.SITE_URL = "http://sales.example.com";
    assert.throws(() => resolveSiteUrl(new Request("https://sales.example.com")), /HTTPS origin/);

    process.env.SITE_URL = "javascript:alert(1)";
    assert.throws(() => resolveSiteUrl(new Request("https://sales.example.com")), /HTTPS origin/);
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousSiteUrl === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = previousSiteUrl;
  }
});

test("opportunity email access is restricted to owners or the assigned member", () => {
  assert.equal(canEmailOpportunity("owner", "owner-id", "rep-id"), true);
  assert.equal(canEmailOpportunity("sales_rep", "rep-id", "rep-id"), true);
  assert.equal(canEmailOpportunity("sales_rep", "rep-id", "another-rep-id"), false);
  assert.equal(canEmailOpportunity("sales_rep", "rep-id", null), false);
});

test("sub-users only receive customer records linked to their own opportunities", () => {
  const accounts = [
    { id: "account-own", organizationId: "org", name: "Own Customer", createdAt: "2026-01-01" },
    { id: "account-other", organizationId: "org", name: "Other Customer", createdAt: "2026-01-01" },
  ];
  const contacts = [
    { id: "contact-own", organizationId: "org", accountId: "account-own", fullName: "Own Contact", createdAt: "2026-01-01" },
    { id: "contact-other", organizationId: "org", accountId: "account-other", fullName: "Other Contact", createdAt: "2026-01-01" },
  ];
  const opportunities = [{
    id: "deal-own",
    company: "Own Customer",
    contact: "Own Contact",
    accountId: "account-own",
    contactId: "contact-own",
  }];

  const scoped = scopeCustomerRecords(accounts, contacts, opportunities, true);

  assert.deepEqual(scoped.accounts.map((account) => account.name), ["Own Customer"]);
  assert.deepEqual(scoped.contacts.map((contact) => contact.fullName), ["Own Contact"]);
});

test("customer RLS migration requires active membership on creator and owner branches", () => {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const migration = readFileSync(
    path.join(testDir, "..", "supabase", "patch-11-active-member-customer-policies.sql"),
    "utf8",
  );
  assert.equal((migration.match(/and status = 'active'/g) ?? []).length >= 12, true);
  assert.equal(migration.includes("or created_by = (select auth.uid())"), false);
  assert.equal(migration.includes("and created_by = (select auth.uid())"), true);
});

test("identity values use NFC normalization before auth and invitations", () => {
  assert.equal(normalizeIdentityEmail("  TéST@Example.COM  "), "tést@example.com");
  assert.equal(normalizeIdentityText("  Jose\u0301  "), "José");
  assert.equal(normalizeIdentityText("José").normalize("NFC"), "José");
});

test("onboarding RPC migration recreates the exact app signature and reloads PostgREST", () => {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const migration = readFileSync(
    path.join(testDir, "..", "supabase", "patch-12-onboarding-rpc.sql"),
    "utf8",
  );
  assert.equal(migration.includes("create or replace function public.save_organization_setup("), true);
  assert.equal(migration.includes("setup_smtp_secure boolean"), true);
  assert.equal(migration.includes("notify pgrst, 'reload schema';"), true);
  assert.equal(migration.includes("setup_organization_id uuid"), true);
});

test("landing page does not redirect authenticated or unauthenticated visitors", () => {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const landingPage = readFileSync(
    path.join(testDir, "..", "components", "marketing", "landing-page.tsx"),
    "utf8",
  );
  assert.equal(landingPage.includes("router.replace"), false);
  assert.equal(landingPage.includes("useAuth"), false);
  assert.equal(landingPage.includes('href="/signup"'), true);
  assert.equal(landingPage.includes('href="/login"'), true);
});

test("login routing waits for organization resolution before choosing a destination", () => {
  assert.equal(getAuthenticatedDestination({
    isAuthenticated: true,
    isOrganizationResolved: false,
    organizationId: null,
  }), null);
  assert.equal(getAuthenticatedDestination({
    isAuthenticated: true,
    isOrganizationResolved: true,
    organizationId: "org-1",
  }), "/dashboard");
  assert.equal(getAuthenticatedDestination({
    isAuthenticated: true,
    isOrganizationResolved: true,
    organizationId: null,
  }), "/onboarding");
});
