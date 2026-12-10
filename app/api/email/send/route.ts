import { canEmailOpportunity, requireActiveMember } from "@/lib/server/auth";
import { loadOrganizationEmailConfig } from "@/lib/server/email-config";
import { sendOrganizationEmail, type OutboundAttachment } from "@/lib/server/email-dispatcher";
import { isUuid, jsonError } from "@/lib/server/http";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RECIPIENTS = 25;
const MAX_ATTACHMENTS = 10;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_MESSAGE_LENGTH = 100_000;

function parseRecipients(value: FormDataEntryValue | null): string[] | null {
  const raw = typeof value === "string" ? value : "";
  if (!raw.trim()) return [];
  const addresses = raw.split(/[,\n;]/).map((address) => address.trim().toLowerCase()).filter(Boolean);
  if (addresses.some((address) => address.length > 254 || !EMAIL_PATTERN.test(address))) return null;
  return [...new Set(addresses)];
}

function optionalId(value: FormDataEntryValue | null): string | null | false {
  if (typeof value !== "string" || !value.trim()) return null;
  return isUuid(value) ? value : false;
}

function safeFilename(filename: string): string {
  return filename.replace(/[\\/\r\n\0]/g, "_").slice(0, 180) || "attachment";
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_ATTACHMENT_BYTES + 2 * 1024 * 1024) {
    return jsonError("Attachments must total 20 MB or less.", 413);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Use a multipart form to send an email.", 400);
  }

  const organizationId = form.get("organizationId");
  const gate = await requireActiveMember(request, organizationId);
  if ("response" in gate) return gate.response;
  const orgId = String(organizationId);

  // Stop one member from using the organization mailbox as a mail relay.
  const sendLimit = checkRateLimit(`email-send:${orgId}:${gate.owner.userId}`, 30, 60 * 60 * 1000);
  if (!sendLimit.allowed) {
    return rateLimitResponse(sendLimit, "You sent many emails in the last hour. Try again later.");
  }

  const to = parseRecipients(form.get("to"));
  const cc = parseRecipients(form.get("cc"));
  const bcc = parseRecipients(form.get("bcc"));
  if (!to || !to.length) return jsonError("Enter at least one valid To email address.", 400);
  if (!cc || !bcc) return jsonError("Check the CC and BCC email addresses.", 400);
  if (new Set([...to, ...cc, ...bcc]).size > MAX_RECIPIENTS) {
    return jsonError(`Use no more than ${MAX_RECIPIENTS} unique recipients.`, 400);
  }

  const subject = String(form.get("subject") ?? "").trim();
  const text = String(form.get("message") ?? "");
  if (!subject || subject.length > 255 || /[\r\n]/.test(subject)) {
    return jsonError("Enter a subject of up to 255 characters on one line.", 400);
  }
  if (!text.trim() || text.length > MAX_MESSAGE_LENGTH) {
    return jsonError("Enter a message of up to 100,000 characters.", 400);
  }

  const opportunityId = optionalId(form.get("opportunityId"));
  const accountId = optionalId(form.get("accountId"));
  const contactId = optionalId(form.get("contactId"));
  if (opportunityId === false || accountId === false || contactId === false) {
    return jsonError("The linked deal or customer is invalid.", 400);
  }

  const attachments: OutboundAttachment[] = [];
  let totalAttachmentBytes = 0;
  for (const entry of form.getAll("attachments")) {
    if (!(entry instanceof File)) return jsonError("An attachment was not a valid file.", 400);
    if (attachments.length >= MAX_ATTACHMENTS) {
      return jsonError(`Attach no more than ${MAX_ATTACHMENTS} files.`, 400);
    }
    totalAttachmentBytes += entry.size;
    if (totalAttachmentBytes > MAX_ATTACHMENT_BYTES) {
      return jsonError("Attachments must total 20 MB or less.", 413);
    }
    attachments.push({
      filename: safeFilename(entry.name),
      content: Buffer.from(await entry.arrayBuffer()),
      contentType: entry.type || "application/octet-stream",
    });
  }

  const [opportunityResult, accountResult, contactResult] = await Promise.all([
    opportunityId
      ? gate.admin.from("opportunities").select("id, owner_id, account_id, contact_id").eq("organization_id", orgId).eq("id", opportunityId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    accountId
      ? gate.admin.from("accounts").select("id").eq("organization_id", orgId).eq("id", accountId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    contactId
      ? gate.admin.from("contacts").select("id, account_id").eq("organization_id", orgId).eq("id", contactId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (opportunityResult.error || accountResult.error || contactResult.error) {
    return jsonError("Could not verify the linked deal or customer.", 500);
  }
  if (
    (opportunityId && !opportunityResult.data) ||
    (accountId && !accountResult.data) ||
    (contactId && !contactResult.data)
  ) {
    return jsonError("The linked deal or customer is not in this organization.", 404);
  }
  if (
    opportunityId &&
    opportunityResult.data &&
    !canEmailOpportunity(gate.owner.role, gate.owner.userId, opportunityResult.data.owner_id)
  ) {
    return jsonError("You can only send email for deals assigned to you.", 403);
  }

  let config;
  try {
    config = await loadOrganizationEmailConfig(gate.admin, orgId);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not load email settings.", 500);
  }
  if (!config) {
    return Response.json(
      { error: "Set up an outbound email provider in Settings before sending customer emails.", needsConfiguration: true },
      { status: 409 },
    );
  }

  const result = await sendOrganizationEmail(config, { to, cc, bcc, subject, text, attachments });
  if (result.error) return jsonError(result.error, 502);

  const sentAt = new Date().toISOString();
  const { data: senderProfile } = await gate.admin
    .from("profiles")
    .select("full_name")
    .eq("id", gate.owner.userId)
    .maybeSingle();
  const sentBy = String(senderProfile?.full_name ?? gate.owner.email ?? "Team member");
  const loggedRecipients = `To: ${to.join(", ")}${cc.length ? `; CC: ${cc.join(", ")}` : ""}`;
  const activityText = `Email sent: ${subject} — ${loggedRecipients}. From ${sentBy}.`;

  const { error: activityError } = await gate.admin.from("activities").insert({
    organization_id: orgId,
    opportunity_id: opportunityId,
    account_id: accountId,
    contact_id: contactId,
    type: "email",
    text: activityText,
    created_by: gate.owner.userId,
    created_by_name: sentBy,
    created_at: sentAt,
    metadata: {
      subject,
      to,
      cc,
      attachment_filenames: attachments.map((attachment) => attachment.filename),
      sent_at: sentAt,
      sender: sentBy,
      sender_email: config.fromEmail,
    },
  });

  const followUpErrors = await Promise.all([
    opportunityId
      ? gate.admin.from("opportunities").update({ last_activity: "Just now" }).eq("organization_id", orgId).eq("id", opportunityId).then(({ error }) => error)
      : Promise.resolve(null),
    accountId
      ? gate.admin.from("accounts").update({ last_contacted_at: sentAt }).eq("organization_id", orgId).eq("id", accountId).then(({ error }) => error)
      : Promise.resolve(null),
    contactId
      ? gate.admin.from("contacts").update({ last_contacted_at: sentAt }).eq("organization_id", orgId).eq("id", contactId).then(({ error }) => error)
      : Promise.resolve(null),
  ]);
  const warning = activityError || followUpErrors.some(Boolean)
    ? "Email delivered, but some activity or Last contacted details could not be saved."
    : null;

  return Response.json(
    { ok: true, sentAt, activityLogged: !activityError, warning },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
