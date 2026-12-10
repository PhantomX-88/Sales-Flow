import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed public invoice links.
 *
 * A bare invoice UUID must not reveal customer contact and bank details, so the
 * public page needs a signed token. The token is an HMAC over the invoice id and
 * an expiry time, using a server-only secret (INVOICE_LINK_SECRET).
 */
const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
const MIN_SECRET_LENGTH = 32;

function readSecret(): string | null {
  const secret = process.env.INVOICE_LINK_SECRET ?? "";
  if (!secret) return null;
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`INVOICE_LINK_SECRET must be at least ${MIN_SECRET_LENGTH} characters.`);
  }
  return secret;
}

export function isInvoiceLinkSigningConfigured(): boolean {
  return Boolean(process.env.INVOICE_LINK_SECRET);
}

function sign(secret: string, invoiceId: string, expiresAt: number): Buffer {
  return createHmac("sha256", secret).update(`${invoiceId}.${expiresAt}`).digest();
}

export function createInvoiceLinkToken(
  invoiceId: string,
  now: number = Date.now(),
  ttlSeconds: number = TOKEN_TTL_SECONDS,
): string {
  const secret = readSecret();
  if (!secret) throw new Error("INVOICE_LINK_SECRET is not configured.");
  const expiresAt = Math.floor(now / 1000) + ttlSeconds;
  return `${expiresAt}.${sign(secret, invoiceId, expiresAt).toString("base64url")}`;
}

/** True only for a well-formed, unexpired token that matches this invoice id. */
export function verifyInvoiceLinkToken(
  invoiceId: string,
  token: string,
  now: number = Date.now(),
): boolean {
  let secret: string | null;
  try {
    secret = readSecret();
  } catch {
    return false;
  }
  if (!secret) return false;

  const [expiresRaw, signature] = String(token ?? "").split(".");
  if (!expiresRaw || !signature) return false;

  const expiresAt = Number(expiresRaw);
  if (!Number.isInteger(expiresAt) || expiresAt * 1000 <= now) return false;

  let received: Buffer;
  try {
    received = Buffer.from(signature, "base64url");
  } catch {
    return false;
  }
  const expected = sign(secret, invoiceId, expiresAt);
  if (received.length !== expected.length) return false;
  return timingSafeEqual(expected, received);
}

/**
 * Build the shareable invoice URL. The token is added only when signing is
 * configured; without the secret the public page refuses to render in
 * production, so a plain URL is a development-only fallback.
 */
export function buildInvoiceUrl(baseUrl: string, invoiceId: string, now: number = Date.now()): string {
  const url = new URL(`/invoices/${invoiceId}`, baseUrl);
  if (isInvoiceLinkSigningConfigured()) {
    url.searchParams.set("t", createInvoiceLinkToken(invoiceId, now));
  }
  return url.toString();
}
