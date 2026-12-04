import { requireActiveMember } from "@/lib/server/auth";
import { getStoredEmailSettings } from "@/lib/server/email-config";
import { jsonError } from "@/lib/server/http";

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId");
  const gate = await requireActiveMember(request, organizationId);
  if ("response" in gate) return gate.response;

  const { data, error } = await gate.admin
    .from("organizations")
    .select("email_settings")
    .eq("id", String(organizationId))
    .maybeSingle();
  if (error) return jsonError("Could not check outbound email configuration.", 500);
  if (!data) return jsonError("Organization not found.", 404);

  const settings = getStoredEmailSettings(data.email_settings);
  const configured = settings.provider === "smtp"
    ? Boolean(settings.smtpHost && settings.smtpUser && settings.smtpPasswordCipher && settings.fromEmail)
    : settings.provider === "resend"
      ? Boolean(settings.resendApiKeyCipher && settings.fromEmail)
      : false;
  return Response.json({ configured }, { headers: { "Cache-Control": "private, no-store" } });
}
