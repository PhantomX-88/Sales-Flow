interface AuthenticatedRouteState {
  isAuthenticated: boolean;
  isOrganizationResolved: boolean;
  organizationId: string | null;
}

export function getAuthenticatedDestination({
  isAuthenticated,
  isOrganizationResolved,
  organizationId,
}: AuthenticatedRouteState): "/dashboard" | "/onboarding" | null {
  if (!isAuthenticated || !isOrganizationResolved) return null;
  return organizationId ? "/dashboard" : "/onboarding";
}
