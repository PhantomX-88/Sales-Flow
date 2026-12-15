import { clientIp, checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import { jsonError, isUuid } from "@/lib/server/http";
import { getAdminClient } from "@/lib/server/supabase-admin";
import { hashPortalToken } from "@/lib/server/tokens";

export const dynamic = "force-dynamic";

const PORTAL_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export async function POST(request: Request) {
  const limit = checkRateLimit(`portal-confirm:${clientIp(request)}`, 6, 15 * 60 * 1000);
  if (!limit.allowed) {
    return rateLimitResponse(limit, "Too many payment confirmations. Try again later.");
  }

  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError("Invalid JSON body.", 400);

  const token = typeof body.token === "string" ? body.token.trim() : "";
  const installmentId = body.installmentId;
  const reference = typeof body.reference === "string" ? body.reference.trim() : "";
  if (!PORTAL_TOKEN.test(token)) return jsonError("This payment link is invalid or expired.", 410);
  if (!isUuid(installmentId)) return jsonError("Choose a valid installment.", 400);
  if (!reference || reference.length > 240) {
    return jsonError("Enter a payment reference of 1 to 240 characters.", 400);
  }

  try {
    const admin = getAdminClient();
    const { data, error } = await admin.rpc("confirm_public_installment_payment", {
      p_token: token,
      p_installment_id: installmentId,
      p_reference: reference,
    });
    if (error) {
      const message = error.message.toLowerCase();
      if (message.includes("invalid or expired") || message.includes("no longer available")) {
        return jsonError("This payment link is invalid or expired.", 410);
      }
      if (message.includes("already settled")) {
        return jsonError("This installment is already settled.", 409);
      }
      if (message.includes("not found")) return jsonError("Installment not found for this payment link.", 404);
      if (message.includes("reference")) return jsonError("Enter a valid payment reference.", 400);
      console.error(`[api/portal/confirm-payment] RPC failed (${error.code ?? "unknown"}).`);
      return jsonError("Your payment confirmation could not be saved.", 500);
    }
    if (data !== true) return jsonError("Your payment confirmation could not be saved.", 500);

    return Response.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error(
      `[api/portal/confirm-payment] Unexpected error (${error instanceof Error ? error.name : "unknown"}).`,
    );
    return jsonError("Your payment confirmation could not be saved.", 500);
  }
}
