import { getSupabaseClient } from "@/lib/supabase";

export interface InviteResult {
  ok: boolean;
  invitationId: string;
  expiresAt?: string;
  acceptUrl?: string | null;
  acceptPath?: string;
  emailSent?: boolean;
  warning?: string | null;
}

export class TeamRouteError extends Error {
  status: number;
  code?: string;
  invitationId?: string;

  constructor(message: string, status: number, code?: string, invitationId?: string) {
    super(message);
    this.name = "TeamRouteError";
    this.status = status;
    this.code = code;
    this.invitationId = invitationId;
  }
}

async function getAccessToken(): Promise<string | null> {
  const { data } = await getSupabaseClient().auth.getSession();
  return data.session?.access_token ?? null;
}

/**
 * Calls an owner-only /api/team/* route with the caller's access token.
 * The server independently verifies the caller is an active owner — this
 * helper never decides permissions itself.
 */
export async function callTeamRoute<T = Record<string, unknown>>(
  path: string,
  body: Record<string, unknown>,
): Promise<T> {
  const accessToken = await getAccessToken();
  if (!accessToken) throw new Error("Sign in to continue.");

  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new TeamRouteError(
        "Could not reach the SalesFlow server. Check your connection and try again. Check Invitations before retrying in case the request already completed.",
        0,
        "NETWORK_ERROR",
      );
    }
    throw error;
  }

  const json = (await response.json().catch(() => null)) as
    | (T & { error?: string; code?: string; invitationId?: string })
    | null;
  if (!response.ok) {
    throw new TeamRouteError(
      json?.error ?? "The request could not be completed.",
      response.status,
      json?.code,
      json?.invitationId,
    );
  }
  return json as T;
}
