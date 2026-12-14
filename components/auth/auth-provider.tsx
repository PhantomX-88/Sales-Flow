"use client";

import * as React from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "@/lib/supabase";
import { normalizeIdentityEmail, normalizeIdentityText } from "@/lib/identity";
import type { OrganizationBankDetails, OrganizationFxSettings } from "@/lib/types";

interface AuthContextValue {
  isAuthenticated: boolean;
  isReady: boolean;
  isOrganizationResolved: boolean;
  configurationError: string | null;
  organizationId: string | null;
  organization: OrganizationProfile | null;
  membershipRole: string | null;
  displayName: string | null;
  userId: string | null;
  resolveOrganization: () => Promise<{ organizationId: string | null; error: string | null }>;
  checkOrganizationTag: (tag: string, excludeOrganizationId?: string | null) => Promise<{ available: boolean; error: string | null }>;
  saveOrganizationSetup: (details: OrganizationSetupDetails, organizationId?: string | null) => Promise<{ organizationId: string | null; error: string | null }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null; organizationId: string | null }>;
  signUp: (fullName: string, email: string, password: string, emailRedirectTo?: string) => Promise<{
    error: string | null;
    needsEmailConfirmation: boolean;
  }>;
  resendConfirmation: (email: string, emailRedirectTo?: string) => Promise<string | null>;
  sendPasswordReset: (email: string) => Promise<string | null>;
  updatePassword: (password: string) => Promise<string | null>;
  signOut: () => void;
}

export interface OrganizationSetupDetails extends OrganizationBankDetails {
  name: string;
  tag: string;
  industry: string;
  country: string;
  expectedSubUsers: number;
  revenueTarget: number;
  currency: "NGN" | "USD";
  targetPeriod: "monthly" | "quarterly" | "annual";
  expectedTransactionsPerMonth: number;
  averageDealSize: number;
  teamType: "field" | "inside" | "agency";
  enabledFeatures: string[];
}

export interface OrganizationProfile extends OrganizationSetupDetails, OrganizationFxSettings {
  id: string;
  onboardingCompleted: boolean;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = React.useState(false);
  const [isReady, setIsReady] = React.useState(false);
  const [isOrganizationResolved, setIsOrganizationResolved] = React.useState(false);
  const [configurationError, setConfigurationError] = React.useState<string | null>(null);
  const [organizationId, setOrganizationId] = React.useState<string | null>(null);
  const [organization, setOrganization] = React.useState<OrganizationProfile | null>(null);
  const [membershipRole, setMembershipRole] = React.useState<string | null>(null);
  const [displayName, setDisplayName] = React.useState<string | null>(null);
  const [userId, setUserId] = React.useState<string | null>(null);

  const resolvePromiseRef = React.useRef<Promise<{ organizationId: string | null; error: string | null }> | null>(null);

  const resolveOrganization = React.useCallback(async () => {
    if (resolvePromiseRef.current) return resolvePromiseRef.current;

    const promise = (async () => {
      setIsOrganizationResolved(false);
    try {
      const supabase = getSupabaseClient();
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) {
        setIsAuthenticated(false);
        setOrganizationId(null);
        return { organizationId: null, error: userError.message };
      }
      if (!userData.user) {
        setIsAuthenticated(false);
        setOrganizationId(null);
        return { organizationId: null, error: "Your sign-in session has expired. Sign in again." };
      }

      const { data: membership, error } = await supabase
        .from("organization_members")
        .select("organization_id, role")
        .eq("user_id", userData.user.id)
        .eq("status", "active")
        .limit(1)
        .maybeSingle();
      if (error) return { organizationId: null, error: error.message };

      const resolvedOrganizationId = membership?.organization_id ?? null;
      setOrganizationId(resolvedOrganizationId);
      setMembershipRole(membership?.role ?? null);
      setUserId(userData.user.id);
      setDisplayName(userData.user.user_metadata.full_name || userData.user.email || null);
      setIsAuthenticated(true);
      if (!resolvedOrganizationId) {
        setOrganization(null);
        return { organizationId: null, error: null };
      }

      const { data: org, error: organizationError } = await supabase
        .from("organizations")
        .select("id, name, currency")
        .eq("id", resolvedOrganizationId)
        .single();
      if (organizationError || !org) {
        console.error("[auth] Could not load optional organization profile fields.", organizationError?.message ?? "No organization row.");
        setOrganization({
          id: resolvedOrganizationId,
          name: "",
          tag: "",
          industry: "",
          country: "",
          expectedSubUsers: 1,
          revenueTarget: 0,
          currency: "NGN",
          targetPeriod: "quarterly",
          expectedTransactionsPerMonth: 0,
          averageDealSize: 0,
          teamType: "inside",
          enabledFeatures: [],
          bankName: "",
          bankAccountName: "",
          bankAccountNumber: "",
          bankPaymentNotes: "",
          usdNgnExchangeRate: 1650,
          fxRateUpdatedAt: "",
          onboardingCompleted: true,
        });
        return { organizationId: resolvedOrganizationId, error: null };
      }

      const { data: details, error: detailsError } = await supabase
        .from("organizations")
        .select("tag, industry, country, expected_sub_users, revenue_target, target_period, expected_transactions_per_month, average_deal_size, team_type, enabled_features, bank_name, bank_account_name, bank_account_number, bank_payment_notes, usd_ngn_exchange_rate, fx_rate_updated_at")
        .eq("id", resolvedOrganizationId)
        .maybeSingle();
      if (detailsError) {
        console.error("[auth] Could not load optional organization settings.", detailsError.message);
      }

      setOrganization({
        id: String(org.id),
        name: String(org.name ?? ""),
        tag: String(details?.tag ?? ""),
        industry: String(details?.industry ?? ""),
        country: String(details?.country ?? ""),
        expectedSubUsers: Number(details?.expected_sub_users ?? 1),
        revenueTarget: Number(details?.revenue_target ?? 0),
        currency: org.currency === "NGN" ? "NGN" : "USD",
        targetPeriod: details?.target_period === "monthly" || details?.target_period === "annual" ? details.target_period : "quarterly",
        expectedTransactionsPerMonth: Number(details?.expected_transactions_per_month ?? 0),
        averageDealSize: Number(details?.average_deal_size ?? 0),
        teamType: details?.team_type === "field" || details?.team_type === "agency" ? details.team_type : "inside",
        enabledFeatures: Array.isArray(details?.enabled_features) ? details.enabled_features.map(String) : [],
        bankName: String(details?.bank_name ?? ""),
        bankAccountName: String(details?.bank_account_name ?? ""),
        bankAccountNumber: String(details?.bank_account_number ?? ""),
        bankPaymentNotes: String(details?.bank_payment_notes ?? ""),
        usdNgnExchangeRate: Number(details?.usd_ngn_exchange_rate ?? 1650),
        fxRateUpdatedAt: String(details?.fx_rate_updated_at ?? ""),
        onboardingCompleted: true,
      });
      return { organizationId: resolvedOrganizationId, error: null };
    } catch (error) {
      return {
        organizationId: null,
        error: error instanceof Error ? error.message : "Could not load your organization.",
      };
    } finally {
      setIsOrganizationResolved(true);
      resolvePromiseRef.current = null;
    }
    })();

    resolvePromiseRef.current = promise;
    return promise;
  }, []);

  React.useEffect(() => {
    if (!organizationId) return;

    const supabase = getSupabaseClient();
    const channel = supabase
      .channel(`organization-settings-${organizationId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "organizations",
          filter: `id=eq.${organizationId}`,
        },
        () => {
          void resolveOrganization();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [organizationId, resolveOrganization]);

  React.useEffect(() => {
    let supabase: SupabaseClient;
    try {
      supabase = getSupabaseClient();
    } catch (error) {
      setConfigurationError(error instanceof Error ? error.message : "Supabase is not configured.");
      setIsReady(true);
      return;
    }
    let mounted = true;

    async function loadSession() {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      if (data.session?.user) {
        await resolveOrganization();
      }
      if (mounted) setIsReady(true);
    }

    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (!mounted) return;
      if (event === "SIGNED_OUT") {
        setIsAuthenticated(false);
        setIsOrganizationResolved(false);
        setOrganizationId(null);
        setOrganization(null);
        setMembershipRole(null);
        setDisplayName(null);
        setUserId(null);
        return;
      }
      // A session that appears after first render — e.g. the Supabase email
      // confirmation link completing its PKCE exchange, or a sign-in in
      // another tab — must also load the organization, otherwise the user
      // stays on the sign-up screen despite being signed in.
      if (event === "SIGNED_IN" || event === "USER_UPDATED" || event === "INITIAL_SESSION") {
        void resolveOrganization();
      }
    });

    void loadSession();
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [resolveOrganization]);

  const signIn = React.useCallback(async (email: string, password: string) => {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizeIdentityEmail(email),
      password,
    });
    if (error || !data.user) return { error: error?.message ?? "Sign-in did not return a user.", organizationId: null };

    const membership = await resolveOrganization();
    if (membership.error) return { error: `Signed in, but could not load your organization: ${membership.error}`, organizationId: null };
    if (!membership.organizationId) {
      // Retry once: a transient empty result or stale session can leave an
      // existing user without a resolved organization on the first pass.
      const retry = await resolveOrganization();
      if (retry.organizationId) return { error: null, organizationId: retry.organizationId };
    }
    return { error: null, organizationId: membership.organizationId };
  }, [resolveOrganization]);

  const MIN_PASSWORD_LENGTH = 8;

  const signUp = React.useCallback(async (fullName: string, email: string, password: string, emailRedirectTo?: string) => {
    if (password.length < MIN_PASSWORD_LENGTH) {
      return {
        error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
        needsEmailConfirmation: false,
      };
    }
    const { data, error } = await getSupabaseClient().auth.signUp({
      email: normalizeIdentityEmail(email),
      password,
      options: {
        ...(emailRedirectTo ? { emailRedirectTo } : {}),
        data: { full_name: normalizeIdentityText(fullName) },
      },
    });
    if (data.session?.user) {
      setUserId(data.session.user.id);
      setDisplayName(data.session.user.user_metadata.full_name || data.session.user.email || null);
      setOrganizationId(null);
      setOrganization(null);
      setMembershipRole(null);
      setIsOrganizationResolved(true);
      setIsAuthenticated(true);
    }
    return {
      error: error?.message ?? null,
      needsEmailConfirmation: !error && !data.session,
    };
  }, []);

  const sendPasswordReset = React.useCallback(async (email: string) => {
    const { error } = await getSupabaseClient().auth.resetPasswordForEmail(normalizeIdentityEmail(email), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    return error?.message ?? null;
  }, []);

  const resendConfirmation = React.useCallback(async (email: string, emailRedirectTo?: string) => {
    const { error } = await getSupabaseClient().auth.resend({
      type: "signup",
      email: normalizeIdentityEmail(email),
      options: emailRedirectTo ? { emailRedirectTo } : undefined,
    });
    return error?.message ?? null;
  }, []);

  const updatePassword = React.useCallback(async (password: string) => {
    if (password.length < MIN_PASSWORD_LENGTH) {
      return Promise.resolve(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    }
    const { error } = await getSupabaseClient().auth.updateUser({ password });
    return error?.message ?? null;
  }, []);

  const signOut = React.useCallback(() => {
    void getSupabaseClient().auth.signOut();
  }, []);

  const checkOrganizationTag = React.useCallback(async (tag: string, excludeOrganizationId?: string | null) => {
    const { data, error } = await getSupabaseClient().rpc("is_organization_tag_available", {
      check_tag: tag,
      exclude_organization_id: excludeOrganizationId ?? null,
    });
    return { available: Boolean(data), error: error?.message ?? null };
  }, []);

  const saveOrganizationSetup = React.useCallback(async (
    details: OrganizationSetupDetails,
    existingOrganizationId?: string | null,
  ) => {
    const { data, error } = await getSupabaseClient().rpc("save_organization_setup", {
      setup_organization_id: existingOrganizationId ?? null,
      setup_name: details.name,
      setup_tag: details.tag,
      setup_industry: details.industry,
      setup_country: details.country,
      setup_expected_sub_users: details.expectedSubUsers,
      setup_revenue_target: details.revenueTarget,
      setup_currency: details.currency,
      setup_target_period: details.targetPeriod,
      setup_expected_transactions_per_month: details.expectedTransactionsPerMonth,
      setup_average_deal_size: details.averageDealSize,
      setup_team_type: details.teamType,
      setup_enabled_features: details.enabledFeatures,
      setup_bank_name: details.bankName,
      setup_bank_account_name: details.bankAccountName,
      setup_bank_account_number: details.bankAccountNumber,
      setup_bank_payment_notes: details.bankPaymentNotes,
      setup_email_provider: "resend",
      setup_smtp_host: null,
      setup_smtp_port: null,
      setup_smtp_user: null,
      setup_smtp_password: null,
      setup_smtp_from: null,
      setup_smtp_secure: true,
    });
    if (error || !data) {
      if (error?.code === "PGRST202") {
        return {
          organizationId: null,
          error: "Workspace setup is temporarily unavailable. The database onboarding migration needs to be applied.",
        };
      }
      return {
        organizationId: null,
        error: error?.message ?? "Organization setup did not return an ID.",
      };
    }

    const savedOrganizationId = String(data);
    setOrganizationId(savedOrganizationId);
    setMembershipRole("owner");
    const resolved = await resolveOrganization();
    if (resolved.error) return { organizationId: savedOrganizationId, error: resolved.error };
    return { organizationId: savedOrganizationId, error: null };
  }, [resolveOrganization]);

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        isReady,
        isOrganizationResolved,
        configurationError,
        organizationId,
        organization,
        membershipRole,
        displayName,
        userId,
        resolveOrganization,
        checkOrganizationTag,
        saveOrganizationSetup,
        signIn,
        signUp,
        resendConfirmation,
        sendPasswordReset,
        updatePassword,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = React.useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }

  return context;
}