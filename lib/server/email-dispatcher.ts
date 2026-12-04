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

  const nodemailer = await import("nodemailer");
  const transporter = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpEncryption === "ssl",
    requireTLS: config.smtpEncryption === "starttls",
    ignoreTLS: config.smtpEncryption === "none",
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
