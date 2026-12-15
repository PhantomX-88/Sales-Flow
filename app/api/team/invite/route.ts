import { jsonError } from "@/lib/server/http";
import { requireActiveManager } from "@/lib/server/auth";
import { resolveSiteUrl, sendInvitationEmail } from "@/lib/server/mailer";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import { generateInviteToken, hashInviteToken } from "@/lib/server/tokens";
import { normalizeIdentityEmail } from "@/lib/identity";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TARGET_PERIODS = ["monthly", "quarterly", "annual"];
const INVITE_ROLES = ["sales_rep", "admin", "finance", "viewer"];

/**
 * POST /api/team/invite — owner or admin invitation creation.
 *
 * 1. Verify caller is an active owner or admin (requireActiveManager).
 * 2. Reject emails that already belong to an active member of any org.
 * 3. Store only the SHA-256 hash of a fresh 32-byte token.
 * 4. Email the raw link through our own sender (never auth.admin.inviteUserByEmail).
 * 5. Rate limit: max 20 invitations per org per hour.
 * 6. Audit log entry.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return jsonError("Invalid JSON body.", 400);

    const gate = await requireActiveManager(request, body.organizationId);
    if ("response" in gate) return gate.response;
    const { owner, admin } = gate;
    const organizationId = String(body.organizationId);

    // Cheap per-user shield; the database invitation slots remain the hard cap.
    const inviteLimit = checkRateLimit(`team-invite:${owner.userId}`, 60, 60 * 60 * 1000);
    if (!inviteLimit.allowed) {
      return rateLimitResponse(inviteLimit, "You made many invitation requests. Try again later.");
    }
    const skipEmail = Boolean(body.skipEmail);

    let siteUrl: string | null = null;
    let siteUrlError: string | null = null;
    try {
      siteUrl = resolveSiteUrl(request);
    } catch (error) {
      siteUrlError = error instanceof Error ? error.message : "SITE_URL is not configured.";
    }

    const email = normalizeIdentityEmail(String(body.email ?? ""));
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      return jsonError("Enter a valid email address.", 400);
    }

    const fullName = String(body.fullName ?? "").trim().slice(0, 120);

    const role = String(body.role ?? "sales_rep");
    if (!INVITE_ROLES.includes(role)) {
      return jsonError("Choose a valid role.", 400);
    }

    const requestedTarget = Number(body.personalTarget ?? 0);
    if (!Number.isFinite(requestedTarget) || requestedTarget < 0 || requestedTarget > 1_000_000_000_000) {
      return jsonError("Personal target must be a positive amount.", 400);
    }
    // Only a sales rep carries a sales target.
    const personalTarget = role === "sales_rep" ? requestedTarget : 0;

    const targetPeriod = String(body.targetPeriod ?? "monthly");
    if (!TARGET_PERIODS.includes(targetPeriod)) {
      return jsonError("Choose a valid target period.", 400);
    }

    // Sweep overdue pendings so the partial unique index stays honest.
    const { error: expiryError } = await admin.rpc("expire_stale_invitations");
    if (expiryError) return jsonError("Could not refresh expired invitations.", 500);

    // Database-side counter serializes concurrent requests for this org.
    const { data: hasInvitationSlot, error: limitError } = await admin.rpc(
      "claim_invitation_slot",
      { target_organization_id: organizationId },
    );
    if (limitError) return jsonError("Could not check invitation limits.", 500);
    if (!hasInvitationSlot) {
      return jsonError("Rate limit reached: at most 20 invitations per organization per hour.", 429);
    }

    // Reject when that email is already an active member of any organization.
    const { data: existingUserId, error: userLookupError } = await admin.rpc("find_auth_user_id", { check_email: email });
    if (userLookupError) return jsonError("Could not check existing membership.", 500);
    if (existingUserId) {
      const { data: activeMember, error: membershipError } = await admin
        .from("organization_members")
        .select("organization_id")
        .eq("user_id", existingUserId)
        .eq("status", "active")
        .limit(1)
        .maybeSingle();
      if (membershipError) return jsonError("Could not check existing membership.", 500);
      if (activeMember) {
        return jsonError(
          activeMember.organization_id === organizationId
            ? "That person is already an active member of this organization."
            : "That email already belongs to a member of another organization.",
          409,
        );
      }
    }

    // One pending invitation per (organization, email).
    const { data: pending, error: pendingError } = await admin
      .from("invitations")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("email", email)
      .eq("status", "pending")
      .limit(1)
      .maybeSingle();
    if (pendingError) return jsonError("Could not check existing invitations.", 500);
    if (pending) {
      return Response.json(
        {
          error: "A pending invitation already exists for that email. Resend it or generate a shareable link instead.",
          code: "PENDING_EXISTS",
          invitationId: pending.id,
        },
        { status: 409 },
      );
    }

    const [{ data: organization, error: organizationError }, { data: inviterProfile, error: profileError }] =
      await Promise.all([
        admin
          .from("organizations")
          .select("name, tag")
          .eq("id", organizationId)
          .maybeSingle(),
        admin.from("profiles").select("full_name").eq("id", owner.userId).maybeSingle(),
      ]);
    if (organizationError || profileError) {
      return jsonError("Could not load organization details for the invitation.", 500);
    }
    if (!organization) return jsonError("Organization not found.", 404);

    // Only the server-validated staff roles reach the database (never owner).
    const rawToken = generateInviteToken();
    const expiresAt = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
    const { data: invitation, error: insertError } = await admin
      .from("invitations")
      .insert({
        organization_id: organizationId,
        email,
        full_name: fullName,
        role,
        personal_target: personalTarget,
        target_period: targetPeriod,
        token_hash: hashInviteToken(rawToken),
        invited_by: owner.userId,
        expires_at: expiresAt,
      })
      .select("id, expires_at")
      .single();

    if (insertError || !invitation) {
      if (insertError?.code === "23505") {
        return jsonError("A pending invitation already exists for that email.", 409);
      }
      if (insertError?.code === "23514") {
        return jsonError(
          "The database does not allow this role yet. Apply the latest SalesFlow database patch, then try again.",
          409,
        );
      }
      if (insertError?.message.includes("plan") || insertError?.message.includes("limit")) {
        return jsonError(insertError.message, 409);
      }
      return jsonError("The invitation could not be created. Try again later.", 500);
    }

    const acceptPath = `/accept-invite?token=${rawToken}`;
    const acceptUrl = siteUrl ? `${siteUrl}${acceptPath}` : null;
    const { sent, error: mailError } =
      !skipEmail && acceptUrl
        ? await sendInvitationEmail({
            to: email,
            organizationName: organization?.name ?? "",
            organizationTag: organization?.tag ?? "",
            inviterName: inviterProfile?.full_name ?? "",
            acceptUrl,
            expiresAt: invitation.expires_at,
            role,
          })
        : {
            sent: false,
            error: skipEmail
              ? null
              : `${siteUrlError ?? "Email origin is not configured."} Share the generated link manually.`,
          };

    const { error: auditError } = await admin.from("audit_log").insert({
      organization_id: organizationId,
      actor_id: owner.userId,
      action: "invitation.created",
      entity: "invitation",
      entity_id: invitation.id,
      metadata: {
        email,
        role,
        personal_target: personalTarget,
        target_period: targetPeriod,
        email_sent: sent,
        skip_email: skipEmail,
      },
    });
    if (auditError) console.error("[api/team/invite] audit log insert failed:", auditError.code ?? "unknown");

    const warning = [
      mailError ?? (sent || skipEmail ? null : "Email is not configured. Share the invitation link manually."),
      auditError ? "The invitation could not be recorded in the audit log." : null,
    ]
      .filter(Boolean)
      .join(" ");

    return Response.json(
      {
        ok: true,
        invitationId: invitation.id,
        expiresAt: invitation.expires_at,
        acceptUrl,
        acceptPath,
        emailSent: sent,
        warning: warning || null,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error(`[api/team/invite] Unexpected server error (${error instanceof Error ? error.name : "unknown"}).`);
    return jsonError("The invitation could not be created. Try again later.", 500);
  }
}
