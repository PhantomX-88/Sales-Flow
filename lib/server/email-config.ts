import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export type EmailProvider = "smtp" | "resend";
export type SmtpEncryption = "ssl" | "starttls";

export interface OrganizationEmailSettings {
  provider: EmailProvider | null;
  smtpHost: string;
  smtpPort: number;
  smtpEncryption: SmtpEncryption;
  smtpUser: string;
  smtpPasswordCipher?: string;
  resendApiKeyCipher?: string;
  fromName: string;
  fromEmail: string;
  replyTo: string;
}

export interface OrganizationEmailConfig extends OrganizationEmailSettings {
  smtpPassword?: string;
  resendApiKey?: string;
}

function encryptionKey(): Buffer {
  const secret = process.env.EMAIL_CONFIG_ENCRYPTION_KEY;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("Set EMAIL_CONFIG_ENCRYPTION_KEY to a secret of at least 32 characters.");
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

export function encryptEmailSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ciphertext].map((part) => part.toString("base64")).join(".");
}

export function decryptEmailSecret(value: string): string {
  const [ivValue, tagValue, ciphertextValue] = value.split(".");
  if (!ivValue || !tagValue || !ciphertextValue) {
    throw new Error("Stored email credentials are invalid. Re-enter the credentials in Settings.");
  }
  const key = encryptionKey();
  try {
    const iv = Buffer.from(ivValue, "base64");
    const tag = Buffer.from(tagValue, "base64");
    if (iv.length !== 12 || tag.length !== 16) {
      throw new Error("Stored email credentials have an invalid IV or authentication tag length.");
    }
    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextValue, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error("Saved email credentials could not be decrypted. Confirm EMAIL_CONFIG_ENCRYPTION_KEY or re-enter the credentials in Settings.");
  }
}

export function getStoredEmailSettings(value: unknown): OrganizationEmailSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      provider: null,
      smtpHost: "",
      smtpPort: 587,
      smtpEncryption: "starttls",
      smtpUser: "",
      fromName: "",
      fromEmail: "",
      replyTo: "",
    };
  }

  const settings = value as Partial<OrganizationEmailSettings>;
  return {
    provider: settings.provider === "smtp" || settings.provider === "resend" ? settings.provider : null,
    smtpHost: typeof settings.smtpHost === "string" ? settings.smtpHost : "",
    smtpPort: Number.isInteger(settings.smtpPort) ? Number(settings.smtpPort) : 587,
    smtpEncryption: settings.smtpEncryption === "ssl" ? "ssl" : "starttls",
    smtpUser: typeof settings.smtpUser === "string" ? settings.smtpUser : "",
    smtpPasswordCipher: typeof settings.smtpPasswordCipher === "string" ? settings.smtpPasswordCipher : undefined,
    resendApiKeyCipher: typeof settings.resendApiKeyCipher === "string" ? settings.resendApiKeyCipher : undefined,
    fromName: typeof settings.fromName === "string" ? settings.fromName : "",
    fromEmail: typeof settings.fromEmail === "string" ? settings.fromEmail : "",
    replyTo: typeof settings.replyTo === "string" ? settings.replyTo : "",
  };
}

export async function loadOrganizationEmailConfig(
  admin: SupabaseClient,
  organizationId: string,
): Promise<OrganizationEmailConfig | null> {
  const { data, error } = await admin
    .from("organizations")
    .select("email_settings")
    .eq("id", organizationId)
    .maybeSingle();
  if (error) {
    throw new Error("Could not load email settings. Apply the outbound email database patch and try again.");
  }
  if (!data) throw new Error("Organization not found.");

  const settings = getStoredEmailSettings(data.email_settings);
  if (!settings.provider) return null;

  return {
    ...settings,
    smtpPassword: settings.smtpPasswordCipher
      ? decryptEmailSecret(settings.smtpPasswordCipher)
      : undefined,
    resendApiKey: settings.resendApiKeyCipher
      ? decryptEmailSecret(settings.resendApiKeyCipher)
      : undefined,
  };
}

export function publicEmailSettings(settings: OrganizationEmailSettings) {
  const { smtpPasswordCipher, resendApiKeyCipher, ...publicSettings } = settings;
  return {
    ...publicSettings,
    smtpPasswordSet: Boolean(smtpPasswordCipher),
    resendApiKeySet: Boolean(resendApiKeyCipher),
  };
}
