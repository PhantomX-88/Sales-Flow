import type { SupabaseClient } from "@supabase/supabase-js";

import { isUuid, jsonError } from "@/lib/server/http";
import { getAdminClient } from "@/lib/server/supabase-admin";

export interface OwnerContext {
  userId: string;
  email: string | null;
  role: string;
}

export function canEmailOpportunity(
  role: string,
  userId: string,
  opportunityOwnerId: string | null,
): boolean {
  return role === "owner" || (Boolean(opportunityOwnerId) && opportunityOwnerId === userId);
}

export function getBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  return header.slice(7).trim() || null;
}

async function requireMembership(
  request: Request,
  organizationId: unknown,
  allowedRoles: string[] | null,
): Promise<{ owner: OwnerContext; admin: SupabaseClient } | { response: Response }> {
  const token = getBearerToken(request);
  if (!token) return { response: jsonError("Sign in to continue.", 401) };
  if (!isUuid(organizationId)) {
    return { response: jsonError("A valid organization id is required.", 400) };
  }

  let admin: SupabaseClient;
  try {
    admin = getAdminClient();
  } catch (error) {
    return { response: jsonError(error instanceof Error ? error.message : "Server is not configured.", 500) };
  }

  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData.user) {
    return { response: jsonError("Your session has expired. Sign in again.", 401) };
  }

  const { data: membership, error: membershipError } = await admin
    .from("organization_members")
    .select("role, status")
    .eq("organization_id", organizationId)
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (membershipError) {
    return { response: jsonError("Could not verify organization access.", 500) };
  }
  if (!membership || membership.status !== "active") {
    return {
      response: jsonError(
        allowedRoles ? "Only an active owner or admin can manage these settings." : "You do not have access to this organization.",
        403,
      ),
    };
  }
  if (allowedRoles && !allowedRoles.includes(membership.role)) {
    return { response: jsonError("Only an active owner or admin can manage these settings.", 403) };
  }

  return {
    owner: {
      userId: userData.user.id,
      email: userData.user.email ?? null,
      role: membership.role,
    },
    admin,
  };
}

/** Verify the caller is an active owner of the target organization. */
export function requireActiveOwner(request: Request, organizationId: unknown) {
  return requireMembership(request, organizationId, ["owner"]);
}

/** Verify the caller is an active owner or admin of the target organization. */
export function requireActiveManager(request: Request, organizationId: unknown) {
  return requireMembership(request, organizationId, ["owner", "admin"]);
}

/** Verify the caller is an active member of the target organization. */
export function requireActiveMember(request: Request, organizationId: unknown) {
  return requireMembership(request, organizationId, null);
}
