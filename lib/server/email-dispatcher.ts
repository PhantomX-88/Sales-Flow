import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

import type { OrganizationEmailConfig } from "@/lib/server/email-config";

export interface OutboundAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface OutboundEmail {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  text: string;
  attachments: OutboundAttachment[];
}

interface SmtpAddress {
  address: string;
  family: number;
}

type ResolveSmtpAddresses = (host: string) => Promise<SmtpAddress[]>;

const IPV4_NON_PUBLIC_RANGES: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

function ipv4ToBigInt(address: string): bigint {
  return address.split(".").reduce((result, octet) => (result << 8n) | BigInt(octet), 0n);
}

function isInIpv4Range(address: string, network: string, length: number): boolean {
  const mask = (0xffffffffn << BigInt(32 - length)) & 0xffffffffn;
  return (ipv4ToBigInt(address) & mask) === (ipv4ToBigInt(network) & mask);
}

function ipv6ToBigInt(address: string): bigint | null {
  if (address.includes("%")) return null;
  let normalized = address.toLowerCase();
  const ipv4Tail = /(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(normalized);
  if (ipv4Tail) {
    if (isIP(ipv4Tail[1]) !== 4) return null;
    const octets = ipv4Tail[1].split(".").map(Number);
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, ipv4Tail.index)}${high}:${low}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = halves.length === 2 ? 8 - left.length - right.length : 0;
  const groups = halves.length === 2
    ? [...left, ...Array.from({ length: missing }, () => "0"), ...right]
    : left;
  if (groups.length !== 8 || groups.some((group) => !/^[\da-f]{1,4}$/.test(group))) return null;
  return groups.reduce((result, group) => (result << 16n) | BigInt(`0x${group}`), 0n);
}

export function isPublicSmtpAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    return !IPV4_NON_PUBLIC_RANGES.some(([network, length]) =>
      isInIpv4Range(address, network, length),
    );
  }
  if (family !== 6) return false;

  const numeric = ipv6ToBigInt(address);
  if (numeric === null) return false;
  const prefix = (bits: number, length: number) => numeric >> BigInt(128 - length) === BigInt(bits);
  return (
    prefix(1, 3) &&
    !prefix(0x20010, 23) &&
    !prefix(0x20010db8, 32) &&
    !prefix(0x2002, 16) &&
    !prefix(0x3fff0, 20)
  );
}

async function resolveSmtpAddresses(host: string): Promise<SmtpAddress[]> {
  return dnsLookup(host, { all: true, verbatim: true });
}

export async function resolvePublicSmtpAddress(
  host: string,
  resolveAddresses: ResolveSmtpAddresses = resolveSmtpAddresses,
): Promise<string> {
  const addresses = await resolveAddresses(host);
  if (!addresses.length || addresses.some(({ address }) => !isPublicSmtpAddress(address))) {
    throw new Error("SMTP host must resolve only to public IP addresses.");
  }
  return addresses.find(({ family }) => family === 4)?.address ?? addresses[0].address;
}

function sender(config: OrganizationEmailConfig) {
  return { name: config.fromName, address: config.fromEmail };
}

function explainDeliveryError(error: unknown): string {
  const code =
    error && typeof error === "object" && "code" in error
      ? String(error.code)
      : "";
  const message = error instanceof Error ? error.message : "";
  const responseCode =
    error && typeof error === "object" && "responseCode" in error
      ? Number(error.responseCode)
      : 0;

  if (code === "EAUTH") return "SMTP authentication failed. Check the username and password/app password.";
  if (code === "ETIMEDOUT" || code === "ESOCKETTIMEDOUT") {
    return "The mail server timed out. Check the host, port, firewall, and connection settings.";
  }
  if (code === "ENOTFOUND" || code === "ECONNECTION") {
    return "Could not reach the mail server. Check the SMTP host and port.";
  }
  if (code === "ETLS" || /tls|ssl|handshake|certificate|wrong version/i.test(message)) {
    return "The TLS connection failed. Check whether this server expects SSL/TLS on port 465 or STARTTLS on port 587.";
  }
  if (responseCode >= 500 && /sender|from address|domain/i.test(message)) {
    return "The mail server rejected the sender address. Check the verified From address and sender-domain policy.";
  }
  if (code === "EENVELOPE") return "The mail server rejected a sender or recipient address.";
  return "The email could not be delivered. Check the mail settings and try again.";
}

async function sendWithSmtp(config: OrganizationEmailConfig, email: OutboundEmail) {
  if (!config.smtpPassword || !config.smtpHost || !config.smtpUser) {
    throw new Error("SMTP settings are incomplete. Re-enter the credentials in Settings.");
  }
  const smtpAddress = await resolvePublicSmtpAddress(config.smtpHost);
  const nodemailer = await import("nodemailer");
  const transporter = nodemailer.createTransport({
    host: smtpAddress,
    port: config.smtpPort,
    secure: config.smtpEncryption === "ssl",
    requireTLS: config.smtpEncryption === "starttls",
    tls: { servername: isIP(config.smtpHost) ? undefined : config.smtpHost },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    auth: { user: config.smtpUser, pass: config.smtpPassword },
  });

  await transporter.sendMail({
    from: sender(config),
    to: email.to,
    cc: email.cc.length ? email.cc : undefined,
    bcc: email.bcc.length ? email.bcc : undefined,
    replyTo: config.replyTo || undefined,
    subject: email.subject,
    text: email.text,
    attachments: email.attachments.map((attachment) => ({
      filename: attachment.filename,
      content: attachment.content,
      contentType: attachment.contentType,
    })),
  });
}

async function sendWithResend(config: OrganizationEmailConfig, email: OutboundEmail) {
  if (!config.resendApiKey) {
    throw new Error("The organization's Resend API key is missing. Update Email Configuration in Settings.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `"${config.fromName.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}" <${config.fromEmail}>`,
        to: email.to,
        cc: email.cc.length ? email.cc : undefined,
        bcc: email.bcc.length ? email.bcc : undefined,
        reply_to: config.replyTo || undefined,
        subject: email.subject,
        text: email.text,
        attachments: email.attachments.map((attachment) => ({
          filename: attachment.filename,
          content: attachment.content.toString("base64"),
          content_type: attachment.contentType,
        })),
      }),
    });

    if (response.ok) return;
    const details = await response.text().catch(() => "");
    if (response.status === 401) throw new Error("The Resend API key is invalid. Check the key in Email Configuration.");
    if (response.status === 403 || response.status === 422) {
      throw new Error("Resend rejected the sender. Verify the sender domain and From address in your Resend account.");
    }
    if (response.status === 429) throw new Error("The Resend account is rate-limited. Try again shortly.");
    console.error(`[email] Resend delivery failed with HTTP ${response.status}: ${details.slice(0, 300)}`);
    throw new Error("Resend could not deliver this email. Review the organization's Resend account and try again.");
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("The Resend service timed out. Try again shortly.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function sendOrganizationEmail(
  config: OrganizationEmailConfig | null,
  email: OutboundEmail,
): Promise<{ error: string | null }> {
  if (!config) {
    return { error: "Set up an outbound email provider in Settings before sending customer emails." };
  }
  try {
    if (config.provider === "smtp") await sendWithSmtp(config, email);
    else if (config.provider === "resend") await sendWithResend(config, email);
    else return { error: "Choose an outbound email provider in Settings before sending." };
    return { error: null };
  } catch (error) {
    return {
      error:
        error instanceof Error && !("code" in error)
          ? error.message
          : explainDeliveryError(error),
    };
  }
}
