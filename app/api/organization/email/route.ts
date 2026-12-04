import { requireActiveOwner } from "@/lib/server/auth";
import {
  encryptEmailSecret,
  getStoredEmailSettings,
  publicEmailSettings,
  type EmailProvider,
  type SmtpEncryption,
} from "@/lib/server/email-config";
import { jsonError } from "@/lib/server/http";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ENCRYPTIONS: SmtpEncryption[] = ["ssl", "starttls", "none"];

function responseSettings(settings: ReturnType<typeof getStoredEmailSettings>) {
  return Response.json(
    { ok: true, settings: publicEmailSettings(settings) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId");
  const gate = await requireActiveOwner(request, organizationId);
  if ("response" in gate) return gate.response;

  const { data, error } = await gate.admin
    .from("organizations")
    .select("email_settings")
    .eq("id", String(organizationId))
    .maybeSingle();
  if (error) return jsonError("Could not load email settings. Apply the outbound email database patch.", 500);
  if (!data) return jsonError("Organization not found.", 404);
  return responseSettings(getStoredEmailSettings(data.email_settings));
}

export async function PUT(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError("Invalid JSON body.", 400);

  const gate = await requireActiveOwner(request, body.organizationId);
  if ("response" in gate) return gate.response;

  const { data: organization, error: loadError } = await gate.admin
    .from("organizations")
    .select("email_settings")
    .eq("id", String(body.organizationId))
    .maybeSingle();
  if (loadError) return jsonError("Could not load existing email settings.", 500);
  if (!organization) return jsonError("Organization not found.", 404);

  const existing = getStoredEmailSettings(organization.email_settings);
  const provider = body.provider;
  if (provider !== "smtp" && provider !== "resend") {
    return jsonError("Choose Custom SMTP or Custom Resend.", 400);
  }

  const fromName = String(body.fromName ?? "").trim().slice(0, 120);
  const fromEmail = String(body.fromEmail ?? "").trim().toLowerCase();
  const replyTo = String(body.replyTo ?? "").trim().toLowerCase();
  if (!fromName || /[\r\n<>]/.test(fromName)) return jsonError("Enter a valid verified sender name.", 400);
  if (!EMAIL_PATTERN.test(fromEmail) || fromEmail.length > 254) {
    return jsonError("Enter a valid verified sender email address.", 400);
  }
  if (replyTo && (!EMAIL_PATTERN.test(replyTo) || replyTo.length > 254)) {
    return jsonError("Enter a valid Reply-To email address.", 400);
  }

  const smtpHost = String(body.smtpHost ?? "").trim().toLowerCase();
  const smtpPort = Number(body.smtpPort);
  const smtpEncryption = body.smtpEncryption as SmtpEncryption;
  const smtpUser = String(body.smtpUser ?? "").trim();
  const smtpPassword = String(body.smtpPassword ?? "");
  const resendApiKey = String(body.resendApiKey ?? "").trim();

  if (provider === "smtp") {
    if (!smtpHost || smtpHost.length > 253 || /[\s/@]/.test(smtpHost)) {
      return jsonError("Enter a valid SMTP host name.", 400);
    }
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
      return jsonError("SMTP port must be between 1 and 65535.", 400);
    }
    if (!ENCRYPTIONS.includes(smtpEncryption)) {
      return jsonError("Choose SSL/TLS, STARTTLS, or None for the connection encryption.", 400);
    }
    if (!smtpUser || smtpUser.length > 254) return jsonError("Enter the SMTP username.", 400);
    if (!smtpPassword && !existing.smtpPasswordCipher) {
      return jsonError("Enter the SMTP password or app password.", 400);
    }
  } else if (!resendApiKey && !existing.resendApiKeyCipher) {
    return jsonError("Enter the organization's Resend API key.", 400);
  }

  try {
    const settings = {
      provider: provider as EmailProvider,
      smtpHost: provider === "smtp" ? smtpHost : "",
      smtpPort: provider === "smtp" ? smtpPort : 587,
      smtpEncryption: provider === "smtp" ? smtpEncryption : "starttls",
      smtpUser: provider === "smtp" ? smtpUser : "",
      smtpPasswordCipher:
        provider === "smtp"
          ? smtpPassword
            ? encryptEmailSecret(smtpPassword)
            : existing.smtpPasswordCipher
          : undefined,
      resendApiKeyCipher:
        provider === "resend"
          ? resendApiKey
            ? encryptEmailSecret(resendApiKey)
            : existing.resendApiKeyCipher
          : undefined,
      fromName,
      fromEmail,
      replyTo,
    };

    const { error: saveError } = await gate.admin
      .from("organizations")
      .update({ email_settings: settings })
      .eq("id", String(body.organizationId));
    if (saveError) return jsonError("Email settings could not be saved.", 500);
    return responseSettings(getStoredEmailSettings(settings));
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Email settings could not be encrypted.", 500);
  }
}
