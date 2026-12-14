import { isUuid, jsonError } from "@/lib/server/http";
import { requireActiveMember } from "@/lib/server/auth";

/** The roles that may record money against an invoice. */
const FINANCE_ROLES = ["owner", "admin", "finance"];

/**
 * POST /api/finance/notify-payment — tell the workspace that money arrived.
 *
 * 1. Verify the caller is an active owner, admin or finance member.
 * 2. Check the invoice belongs to the caller's organization.
 * 3. Write one `payment_received` activity row, not one row per owner.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as
      | { organizationId?: unknown; invoiceId?: unknown }
      | null;
    if (!body) return jsonError("Invalid JSON body.", 400);

    const gate = await requireActiveMember(request, body.organizationId);
    if ("response" in gate) return gate.response;
    const { owner, admin } = gate;
    const organizationId = String(body.organizationId);

    if (!FINANCE_ROLES.includes(owner.role)) {
      return jsonError("Only finance, an admin or the owner can send this notice.", 403);
    }
    if (!isUuid(body.invoiceId)) {
      return jsonError("A valid invoice id is required.", 400);
    }

    const { data: invoice, error: invoiceError } = await admin
      .from("invoices")
      .select("id, invoice_number")
      .eq("id", body.invoiceId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (invoiceError) return jsonError("Could not load the invoice.", 500);
    if (!invoice) return jsonError("Invoice not found.", 404);

    const { error: activityError } = await admin.from("activities").insert({
      organization_id: organizationId,
      opportunity_id: null,
      account_id: null,
      contact_id: null,
      type: "payment_received",
      text: `Payment received on invoice ${invoice.invoice_number}.`,
      metadata: {
        invoice_id: invoice.id,
        invoice_number: invoice.invoice_number,
        recorded_by: owner.userId,
      },
      next_step: null,
      due_date: null,
      created_by: owner.userId,
    });
    if (activityError) {
      console.error("[api/finance/notify-payment] activity insert failed:", activityError.code ?? "unknown");
      return jsonError("The payment notice could not be saved.", 500);
    }

    return Response.json({ success: true });
  } catch (error) {
    console.error(
      `[api/finance/notify-payment] Unexpected server error (${error instanceof Error ? error.name : "unknown"}).`,
      error,
    );
    return jsonError("The payment notification could not be sent.", 500);
  }
}
