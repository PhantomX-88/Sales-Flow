import { jsonError, isUuid } from "@/lib/server/http";
import { requireActiveMember } from "@/lib/server/auth";
import { buildInvoiceUrl } from "@/lib/server/invoice-links";
import { resolveSiteUrl } from "@/lib/server/mailer";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/invoices/link — signed shareable invoice URL for an active member.
 *
 * The public invoice page needs a signed token, so the browser asks the server
 * for the link instead of building it from the raw invoice id.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return jsonError("Invalid JSON body.", 400);

    const gate = await requireActiveMember(request, body.organizationId);
    if ("response" in gate) return gate.response;

    const invoiceId = String(body.invoiceId ?? "");
    if (!isUuid(invoiceId)) return jsonError("A valid invoice id is required.", 400);

    const limit = checkRateLimit(`invoice-link:${gate.owner.userId}`, 60, 60 * 60 * 1000);
    if (!limit.allowed) {
      return rateLimitResponse(limit, "Too many invoice links were requested. Try again later.");
    }

    const { data: invoice, error } = await gate.admin
      .from("invoices")
      .select("id, status")
      .eq("organization_id", String(body.organizationId))
      .eq("id", invoiceId)
      .maybeSingle();
    if (error) return jsonError("Could not load this invoice.", 500);
    if (!invoice) return jsonError("Invoice not found.", 404);
    if (invoice.status !== "approved" && invoice.status !== "sent") {
      return jsonError("Only approved invoices can be shared with a customer.", 409);
    }

    let siteUrl: string;
    try {
      siteUrl = resolveSiteUrl(request);
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : "SITE_URL is not configured.", 500);
    }

    return Response.json(
      { url: buildInvoiceUrl(siteUrl, invoiceId) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error(
      `[api/invoices/link] Unexpected error (${error instanceof Error ? error.name : "unknown error"}).`,
    );
    return jsonError("Could not create the invoice link.", 500);
  }
}
