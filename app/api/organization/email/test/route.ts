import { requireActiveOwner } from "@/lib/server/auth";
import { loadOrganizationEmailConfig } from "@/lib/server/email-config";
import { sendOrganizationEmail } from "@/lib/server/email-dispatcher";
import { jsonError } from "@/lib/server/http";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError("Invalid JSON body.", 400);

  const gate = await requireActiveOwner(request, body.organizationId);
  if ("response" in gate) return gate.response;

  const to = String(body.to ?? "").trim().toLowerCase();
  if (!EMAIL_PATTERN.test(to)) return jsonError("Enter a valid address to receive the test email.", 400);

  try {
    const config = await loadOrganizationEmailConfig(gate.admin, String(body.organizationId));
    if (!config) {
      return Response.json(
        { ok: false, needsConfiguration: true, error: "Save an email provider before sending a test." },
        { status: 409 },
      );
    }

    const result = await sendOrganizationEmail(config, {
      to: [to],
      cc: [],
      bcc: [],
      subject: "SalesFlow email configuration test",
      text: "This test email confirms that your SalesFlow outbound email configuration can authenticate and send mail.",
      attachments: [],
    });
    if (result.error) return jsonError(result.error, 502);
    return Response.json({ ok: true, message: `Test email sent to ${to}.` });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "The email configuration test failed.", 500);
  }
}
