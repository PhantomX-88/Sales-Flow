"use client";

import { BarChart3, Check, LockKeyhole } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";

import { AuthShell } from "@/components/auth/auth-pages";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabaseClient } from "@/lib/supabase";

interface LookupInfo {
  email: string;
  role: string;
  organizationName: string;
  organizationTag: string;
  expiresAt: string;
}

/** The invite card names the role the owner picked, never a fixed label. */
function invitedRoleLabel(role: string): string {
  if (role === "admin") return "an admin";
  if (role === "finance") return "a finance user";
  if (role === "sales_rep") return "a sales representative";
  return "a team member";
}

type LookupState =
  | { kind: "loading" }
  | { kind: "invalid"; message: string }
  | { kind: "valid"; info: LookupInfo };

/**
 * /accept-invite — token-driven join flow.
 *
 * The invited email is LOCKED (never editable) and the role, organization,
 * target and expiry are read server-side from the invitations row. The raw
 * token only identifies the invitation; the accept itself runs through the
 * accept_invitation SECURITY DEFINER RPC as the logged-in invited user.
 */
export function AcceptInvitePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const { isAuthenticated, isReady, resolveOrganization, signIn, signUp, resendConfirmation, signOut } = useAuth();

  const [lookup, setLookup] = useState<LookupState>({ kind: "loading" });
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [confirmSent, setConfirmSent] = useState(false);
  const [confirmResentAt, setConfirmResentAt] = useState<string | null>(null);
  const [confirmResendError, setConfirmResendError] = useState<string | null>(null);
  const [confirmResending, setConfirmResending] = useState(false);
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let active = true;
    async function lookupInvite() {
      if (!token) {
        setLookup({ kind: "invalid", message: "This invitation link is missing its token." });
        return;
      }
      try {
        const response = await fetch(`/api/invite/lookup?token=${encodeURIComponent(token)}`);
        const json = await response.json().catch(() => null);
        if (!active) return;
        if (!response.ok || !json?.email) {
          setLookup({ kind: "invalid", message: json?.error ?? "This invitation link is invalid." });
          return;
        }
        setLookup({
          kind: "valid",
          info: {
            email: String(json.email),
            role: String(json.role ?? "sales_rep"),
            organizationName: String(json.organizationName ?? ""),
            organizationTag: String(json.organizationTag ?? ""),
            expiresAt: String(json.expiresAt ?? ""),
          },
        });
      } catch {
        if (active) setLookup({ kind: "invalid", message: "Could not reach the server. Try again." });
      }
    }
    void lookupInvite();
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!isReady || !isAuthenticated) {
      setUserEmail(null);
      return;
    }
    let active = true;
    void getSupabaseClient()
      .auth.getUser()
      .then(({ data }) => {
        if (active) setUserEmail(data.user?.email?.toLowerCase() ?? null);
      });
    // The Supabase email-confirmation link returns with a PKCE code that the
    // client exchanges slightly AFTER first render; pick up that late
    // sign-in (and any sign-out) so the page reflects the real state.
    const { data: listener } = getSupabaseClient().auth.onAuthStateChange((event) => {
      if (!active) return;
      if (event === "SIGNED_IN" || event === "USER_UPDATED" || event === "INITIAL_SESSION") {
        void getSupabaseClient()
          .auth.getUser()
          .then(({ data }) => {
            if (active) setUserEmail(data.user?.email?.toLowerCase() ?? null);
          });
      }
      if (event === "SIGNED_OUT") {
        if (active) setUserEmail(null);
      }
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [isAuthenticated, isReady]);

  // While waiting for email confirmation, detect a session that appears in a
  // another tab (the user confirms the email elsewhere, or arrives back from
  // the confirmation link). resolveOrganization() flips isAuthenticated, and
  // the email-match check above takes over from there.
  useEffect(() => {
    if (lookup.kind !== "valid" || !confirmSent || isAuthenticated) return;
    let active = true;
    const check = async () => {
      const { data } = await getSupabaseClient().auth.getSession();
      if (active && data.session) await resolveOrganization();
    };
    const timer = window.setInterval(() => void check(), 3000);
    void check();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [confirmSent, isAuthenticated, lookup.kind, resolveOrganization]);

  const handleSignUp = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (lookup.kind !== "valid") return;
      if (!fullName.trim()) {
        setFormError("Enter your full name.");
        return;
      }
      if (password.length < 8) {
        setFormError("Password must be at least 8 characters.");
        return;
      }
      setPending(true);
      setFormError(null);
      try {
        // Confirmation link returns to this exact page with the same token.
        const redirect = `${window.location.origin}/accept-invite?token=${encodeURIComponent(token)}`;
        const result = await signUp(fullName.trim(), lookup.info.email, password, redirect);
        if (result.error) {
          setFormError(result.error);
          return;
        }
        if (result.needsEmailConfirmation) {
          setConfirmSent(true);
        }
        // A returned session (confirmation disabled) is picked up by the
        // auth-state listener above; the authenticated render path shows
        // the Accept screen automatically.
      } catch (error) {
        setFormError(error instanceof Error ? error.message : "Could not create your account.");
      } finally {
        setPending(false);
      }
    },
    [lookup, fullName, password, signUp, token],
  );

  const handleSignIn = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (lookup.kind !== "valid") return;
      if (!password) {
        setFormError("Enter your password.");
        return;
      }
      setPending(true);
      setFormError(null);
      try {
        const result = await signIn(lookup.info.email, password);
        if (result.error) setFormError(result.error);
      } catch (error) {
        setFormError(error instanceof Error ? error.message : "Could not sign in.");
      } finally {
        setPending(false);
      }
    },
    [lookup, password, signIn],
  );

  const handleAccept = useCallback(async () => {
    setPending(true);
    setAcceptError(null);
    try {
      const { error } = await getSupabaseClient().rpc("accept_invitation", { raw_token: token });
      if (error) {
        setAcceptError(error.message);
        return;
      }
      const resolved = await resolveOrganization();
      if (resolved.error) {
        setAcceptError(resolved.error);
        return;
      }
      router.replace("/dashboard");
    } catch (error) {
      setAcceptError(error instanceof Error ? error.message : "Could not accept this invitation.");
    } finally {
      setPending(false);
    }
  }, [token, resolveOrganization, router]);

  const info = lookup.kind === "valid" ? lookup.info : null;
  const emailMatches = Boolean(info && userEmail && userEmail === info.email.toLowerCase());

  if (lookup.kind === "loading" || !isReady) {
    return (
      <AuthShell>
        <p className="text-sm text-muted-foreground">Loading invitation…</p>
      </AuthShell>
    );
  }

  if (lookup.kind === "invalid") {
    return (
      <AuthShell>
        <div className="w-full max-w-sm space-y-4 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center icon-soft-danger">
            <LockKeyhole className="h-5 w-5" />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">Invitation unavailable</h1>
          <p className="text-sm text-muted-foreground">{lookup.message}</p>
          <Button variant="outline" onClick={() => router.replace("/")}>
            Back to SalesFlow
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (confirmSent && info) {
    const confirmedElsewhere = async () => {
      const { data } = await getSupabaseClient().auth.getSession();
      if (data.session) {
        await resolveOrganization();
      } else {
        setConfirmSent(false);
      }
    };
    const handleResendConfirmation = async () => {
      setConfirmResendError(null);
      setConfirmResending(true);
      try {
        const redirect = `${window.location.origin}/accept-invite?token=${encodeURIComponent(token)}`;
        const errorMessage = await resendConfirmation(info.email, redirect);
        if (errorMessage) {
          setConfirmResendError(errorMessage);
        } else {
          setConfirmResentAt(new Date().toLocaleTimeString());
        }
      } catch (error) {
        setConfirmResendError(error instanceof Error ? error.message : "The confirmation email could not be resent.");
      } finally {
        setConfirmResending(false);
      }
    };
    return (
      <AuthShell>
        <div className="w-full max-w-sm space-y-4 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center icon-soft-success">
            <Check className="h-5 w-5" />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">Confirm your email</h1>
          <p className="text-sm text-muted-foreground">
            We sent a confirmation link to <span className="font-medium text-foreground">{info.email}</span>.
            Open it — if it opens a different address, copy it into the browser running this site —
            and you will return to this invitation automatically.
          </p>
          {confirmResentAt ? (
            <p role="status" className="text-sm text-success">
              Confirmation email resent at {confirmResentAt}. Check the invited inbox — and the spam folder.
            </p>
          ) : null}
          {confirmResendError ? (
            <p role="alert" className="text-sm text-destructive">{confirmResendError}</p>
          ) : null}
          <div className="flex flex-col gap-2">
            <Button variant="outline" onClick={() => void handleResendConfirmation()} disabled={confirmResending}>
              {confirmResending ? "Resending…" : "Resend confirmation email"}
            </Button>
            <Button variant="ghost" onClick={() => void confirmedElsewhere()}>
              I have confirmed — continue
            </Button>
          </div>
        </div>
      </AuthShell>
    );
  }

  if (isAuthenticated && info) {
    if (!emailMatches) {
      return (
        <AuthShell>
          <div className="w-full max-w-md space-y-4">
            <h1 className="text-2xl font-semibold tracking-tight">Wrong account</h1>
            <p className="text-sm text-muted-foreground">
              You are signed in as <span className="font-medium text-foreground">{userEmail ?? "another user"}</span>,
              but this invitation was sent to <span className="font-medium text-foreground">{info.email}</span>.
            </p>
            <Button
              onClick={() => {
                signOut();
                setUserEmail(null);
                setFormError(null);
                setAcceptError(null);
              }}
            >
              Sign out and switch account
            </Button>
          </div>
        </AuthShell>
      );
    }

    return (
      <AuthShell>
        <div className="w-full max-w-md space-y-5">
          <div className="space-y-2 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
              <BarChart3 className="h-5 w-5" />
            </span>
            <h1 className="text-2xl font-semibold tracking-tight">Join {info.organizationName}</h1>
            <p className="text-sm text-muted-foreground">
              You were invited to join as {invitedRoleLabel(info.role)}
              {info.organizationTag ? (
                <>
                  {" "}
                  <span className="rounded-md border border-border bg-muted px-1.5 py-0.5 text-xs font-semibold">
                    {info.organizationTag}
                  </span>
                </>
              ) : null}
              .
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="accept-email">Invited email</Label>
            <div className="relative">
              <Input id="accept-email" value={info.email} readOnly className="pr-9" />
              <LockKeyhole className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            </div>
            <p className="text-2xs text-muted-foreground">
              Locked to the invited address. {info.expiresAt ? `Expires ${new Date(info.expiresAt).toLocaleString()}.` : ""}
            </p>
          </div>

          {acceptError ? (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {acceptError}
            </p>
          ) : null}

          <Button className="h-11 w-full" onClick={() => void handleAccept()} disabled={pending}>
            {pending ? "Joining…" : "Accept invitation"}
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-2">
          <p className="text-sm font-medium text-primary">Join {info?.organizationName ?? "the team"}</p>
          <h1 className="text-3xl font-semibold tracking-tight">
            {mode === "signup" ? "Create your account" : "Sign in to accept"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {mode === "signup"
              ? "Create your account, then accept the invitation to join."
              : "Sign in with the invited email to accept your invitation."}
          </p>
        </div>

        <form className="space-y-5" onSubmit={mode === "signup" ? handleSignUp : handleSignIn}>
          <div className="space-y-2">
            <Label htmlFor="accept-email">Invited email</Label>
            <Input id="accept-email" value={info?.email ?? ""} readOnly />
          </div>

          {mode === "signup" ? (
            <div className="space-y-2">
              <Label htmlFor="accept-name">Full name</Label>
              <Input
                id="accept-name"
                name="fullName"
                type="text"
                required
                autoComplete="name"
                placeholder="Alex Morgan"
                value={fullName}
                onChange={(event) => {
                  setFullName(event.target.value);
                  setFormError(null);
                }}
              />
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="accept-password">
              {mode === "signup" ? "Choose a password" : "Password"}
            </Label>
            <Input
              id="accept-password"
              name="password"
              type="password"
              required
              minLength={mode === "signup" ? 8 : undefined}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              placeholder={mode === "signup" ? "At least 8 characters" : "Enter your password"}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setFormError(null);
              }}
            />
          </div>

          {formError ? (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          ) : null}

          <Button className="h-11 w-full" type="submit" disabled={pending}>
            {pending
              ? mode === "signup"
                ? "Creating account…"
                : "Signing in…"
              : mode === "signup"
                ? "Create account & continue"
                : "Sign in & continue"}
          </Button>

          <div className="flex items-center justify-between text-sm">
            <button
              type="button"
              className="font-medium text-primary hover:underline"
              onClick={() => {
                setMode(mode === "signup" ? "signin" : "signup");
                setFormError(null);
              }}
            >
              {mode === "signup" ? "Already have an account? Sign in" : "New here? Create an account"}
            </button>
            <Link className="text-xs font-medium text-muted-foreground hover:underline" href="/">
              Back to SalesFlow
            </Link>
          </div>
        </form>
      </div>
    </AuthShell>
  );
}
