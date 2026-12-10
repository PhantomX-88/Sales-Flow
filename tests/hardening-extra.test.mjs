import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { buildContentSecurityPolicy, securityHeaders } from "../lib/csp.mjs";

const require = createRequire(import.meta.url);
const { checkRateLimit, resetRateLimits, clientIp } = require("../lib/server/rate-limit.ts");
const {
  buildInvoiceUrl,
  createInvoiceLinkToken,
  isInvoiceLinkSigningConfigured,
  verifyInvoiceLinkToken,
} = require("../lib/server/invoice-links.ts");
const { summarizeInvoice } = require("../lib/invoice-view.ts");

const SECRET = "test-invoice-link-secret-with-32-chars";
const INVOICE_ID = "0f7d3a52-6a3e-4c1b-9f8a-2b6c7d8e9f01";

function withSecret(secret, run) {
  const previous = process.env.INVOICE_LINK_SECRET;
  if (secret === undefined) delete process.env.INVOICE_LINK_SECRET;
  else process.env.INVOICE_LINK_SECRET = secret;
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env.INVOICE_LINK_SECRET;
    else process.env.INVOICE_LINK_SECRET = previous;
  }
}

test("rate limiter blocks after the limit and resets after the window", () => {
  resetRateLimits();
  const start = 1_000_000;
  assert.equal(checkRateLimit("ip-a", 2, 60_000, start).allowed, true);
  assert.equal(checkRateLimit("ip-a", 2, 60_000, start + 10).remaining, 0);
  const blocked = checkRateLimit("ip-a", 2, 60_000, start + 20);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 60);

  assert.equal(checkRateLimit("ip-b", 2, 60_000, start + 20).allowed, true);
  assert.equal(checkRateLimit("ip-a", 2, 60_000, start + 60_001).allowed, true);
});

test("rate limiter rejects a bad limit or window", () => {
  assert.throws(() => checkRateLimit("ip", 0, 1000), /positive limit and window/);
  assert.throws(() => checkRateLimit("ip", 1, 0), /positive limit and window/);
});

test("client IP prefers the first forwarded hop and falls back safely", () => {
  assert.equal(
    clientIp(new Request("https://sales.example.com", { headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" } })),
    "203.0.113.9",
  );
  assert.equal(clientIp(new Request("https://sales.example.com", { headers: { "x-real-ip": "198.51.100.4" } })), "198.51.100.4");
  assert.equal(clientIp(new Request("https://sales.example.com")), "unknown");
});

test("invoice links carry a token that binds the invoice id and expiry", () => {
  withSecret(SECRET, () => {
    const now = 1_800_000_000_000;
    const token = createInvoiceLinkToken(INVOICE_ID, now, 3600);
    assert.equal(verifyInvoiceLinkToken(INVOICE_ID, token, now + 1000), true);
    assert.equal(verifyInvoiceLinkToken(INVOICE_ID, token, now + 3_601_000), false, "expired token must fail");
    assert.equal(
      verifyInvoiceLinkToken("1f7d3a52-6a3e-4c1b-9f8a-2b6c7d8e9f01", token, now + 1000),
      false,
      "token for one invoice must not open another",
    );
    assert.equal(verifyInvoiceLinkToken(INVOICE_ID, `${token}x`, now + 1000), false);
    assert.equal(verifyInvoiceLinkToken(INVOICE_ID, "no-dot", now + 1000), false);
    assert.equal(verifyInvoiceLinkToken(INVOICE_ID, "", now + 1000), false);

    const url = new URL(buildInvoiceUrl("https://sales.example.com", INVOICE_ID, now));
    assert.equal(url.pathname, `/invoices/${INVOICE_ID}`);
    assert.equal(verifyInvoiceLinkToken(INVOICE_ID, url.searchParams.get("t"), now + 1000), true);
  });
});

test("invoice links fail closed without a usable secret", () => {
  withSecret(undefined, () => {
    assert.equal(isInvoiceLinkSigningConfigured(), false);
    assert.throws(() => createInvoiceLinkToken(INVOICE_ID), /not configured/);
    assert.equal(verifyInvoiceLinkToken(INVOICE_ID, "anything", Date.now()), false);
    assert.equal(buildInvoiceUrl("https://sales.example.com", INVOICE_ID).includes("?t="), false);
  });
  withSecret("too-short", () => {
    assert.equal(verifyInvoiceLinkToken(INVOICE_ID, "1.abc", Date.now()), false);
    assert.throws(() => createInvoiceLinkToken(INVOICE_ID), /at least 32 characters/);
  });
});

test("public invoice totals use stored values and fall back to the deal amount", () => {
  const full = summarizeInvoice({
    amount: 1000,
    subtotal: 1000,
    applyVat: true,
    vatAmount: 75,
    totalAmount: 1075,
    amountPaid: 1075,
  });
  assert.deepEqual(full, {
    subtotal: 1000,
    applyVat: true,
    vatAmount: 75,
    totalDue: 1075,
    amountPaid: 1075,
    balanceRemaining: 0,
    status: "Paid in Full",
  });

  const partial = summarizeInvoice({ amount: 1000, applyVat: false, amountPaid: 400 });
  assert.equal(partial.totalDue, 1000);
  assert.equal(partial.balanceRemaining, 600);
  assert.equal(partial.status, "Installment Plan");

  const fresh = summarizeInvoice({ amount: 800, applyVat: true });
  assert.equal(fresh.vatAmount, 60);
  assert.equal(fresh.balanceRemaining, 800);
  assert.equal(fresh.status, "Approved");

  const overpaid = summarizeInvoice({ amount: 500, totalAmount: 500, amountPaid: 900 });
  assert.equal(overpaid.amountPaid, 500);
  assert.equal(overpaid.balanceRemaining, 0);
});

test("security headers add a strict CSP and only send HSTS in production", () => {
  const production = buildContentSecurityPolicy({
    isProduction: true,
    supabaseUrl: "https://project.supabase.co",
  });
  assert.match(production, /default-src 'self'/);
  assert.match(production, /object-src 'none'/);
  assert.match(production, /frame-ancestors 'none'/);
  assert.match(production, /base-uri 'self'/);
  assert.match(production, /connect-src 'self' https:\/\/project\.supabase\.co wss:\/\/project\.supabase\.co/);
  assert.match(production, /upgrade-insecure-requests/);
  assert.equal(production.includes("'unsafe-eval'"), false);

  const development = buildContentSecurityPolicy({ isProduction: false, supabaseUrl: null });
  assert.equal(development.includes("'unsafe-eval'"), true);
  assert.equal(development.includes("upgrade-insecure-requests"), false);
  assert.match(development, /https:\/\/\*\.supabase\.co/);

  const headers = securityHeaders({ isProduction: true, supabaseUrl: "https://project.supabase.co" });
  assert.equal(headers.some((header) => header.key === "Content-Security-Policy"), true);
  assert.equal(headers.some((header) => header.key === "Strict-Transport-Security"), true);
  assert.equal(headers.some((header) => header.key === "X-Frame-Options" && header.value === "DENY"), true);
  assert.equal(
    securityHeaders({ isProduction: false, supabaseUrl: null }).some(
      (header) => header.key === "Strict-Transport-Security",
    ),
    false,
  );
});
