import { jsonError, isUuid } from "@/lib/server/http";
import { requireActiveMember } from "@/lib/server/auth";
import { resolveSiteUrl } from "@/lib/server/mailer";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import { generatePortalToken, hashPortalToken } from "@/lib/server/tokens";

export const dynamic = "force-dynamic";

/**
 * POST /api/invoices/link — create a revocable, hashed-token client portal link.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return jsonError("Invalid JSON body.", 400);

    const gate = await requireActiveMember(request, body.organizationId);
    if ("response" in gate) return gate.response;
    if (gate.owner.role === "viewer") {
      return jsonError("Finance viewers cannot create or manage client links.", 403);
    }

    const invoiceId = String(body.invoiceId ?? "");
    if (!isUuid(invoiceId)) return jsonError("A valid invoice id is required.", 400);

    const limit = checkRateLimit(`invoice-link:${gate.owner.userId}`, 60, 60 * 60 * 1000);
    if (!limit.allowed) {
      return rateLimitResponse(limit, "Too many invoice links were requested. Try again later.");
    }

    const { data: invoice, error } = await gate.admin
      .from("invoices")
      .select("id, opportunity_id, status")
      .eq("organization_id", String(body.organizationId))
      .eq("id", invoiceId)
      .maybeSingle();
    if (error) return jsonError("Could not load this invoice.", 500);
    if (!invoice) return jsonError("Invoice not found.", 404);
    if (!["approved", "sent", "part_paid", "paid"].includes(invoice.status)) {
      return jsonError("Only approved invoices can be shared with a customer.", 409);
    }

    if (gate.owner.role === "sales_rep") {
      const { data: opportunity, error: opportunityError } = await gate.admin
        .from("opportunities")
        .select("owner_id")
        .eq("organization_id", String(body.organizationId))
        .eq("id", invoice.opportunity_id)
        .maybeSingle();
      if (opportunityError) return jsonError("Could not verify access to this deal.", 500);
      if (opportunity?.owner_id !== gate.owner.userId) {
        return jsonError("You do not have access to this invoice.", 403);
      }
    }

    const { data: subscription, error: subscriptionError } = await gate.admin
      .from("subscriptions")
      .select("portal_enabled, status")
      .eq("organization_id", String(body.organizationId))
      .maybeSingle();
    if (subscriptionError) return jsonError("Could not verify the client portal entitlement.", 500);
    if (!subscription?.portal_enabled || !["trialing", "active"].includes(subscription.status)) {
      return jsonError("The client portal is not enabled for this organization.", 403);
    }

    let siteUrl: string;
    try {
      siteUrl = resolveSiteUrl(request);
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : "SITE_URL is not configured.", 500);
    }

    const rawToken = generatePortalToken();
    const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
    const { error: insertError } = await gate.admin.from("portal_links").insert({
      token_hash: hashPortalToken(rawToken),
      organization_id: String(body.organizationId),
      opportunity_id: invoice.opportunity_id,
      invoice_id: invoice.id,
      expires_at: expiresAt,
      created_by: gate.owner.userId,
    });
    if (insertError) {
      console.error(`[api/invoices/link] Portal link insert failed (${insertError.code ?? "unknown"}).`);
      return jsonError("Could not create the client payment link.", 500);
    }

    return Response.json(
      { url: `${siteUrl}/p/${rawToken}`, expiresAt },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error(
      `[api/invoices/link] Unexpected error (${error instanceof Error ? error.name : "unknown error"}).`,
    );
    return jsonError("Could not create the invoice link.", 500);
  }
}
