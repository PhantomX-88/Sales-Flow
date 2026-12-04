"use client";

import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import * as React from "react";

import {
  useAuth,
  type OrganizationProfile,
  type OrganizationSetupDetails,
} from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const INDUSTRIES = [
  "Technology",
  "Professional services",
  "Financial services",
  "Healthcare",
  "Manufacturing",
  "Retail and commerce",
  "Other",
];

const EMPTY_SETUP: OrganizationSetupDetails = {
  name: "",
  tag: "",
  industry: "Technology",
  country: "",
  expectedSubUsers: 1,
  revenueTarget: 0,
  currency: "USD",
  targetPeriod: "monthly",
  expectedTransactionsPerMonth: 0,
  averageDealSize: 0,
  teamType: "inside",
  enabledFeatures: [],
  bankName: "",
  bankAccountName: "",
  bankAccountNumber: "",
  bankPaymentNotes: "",
  emailProvider: "resend",
  smtpHost: "",
  smtpPort: 587,
  smtpUser: "",
  smtpPassword: "",
  smtpFrom: "",
  smtpSecure: true,
};

function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

const selectClass = "flex h-10 w-full rounded-lg border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

export function OrganizationSetupForm({
  mode,
  initial,
  onComplete,
}: {
  mode: "onboarding" | "settings";
  initial?: OrganizationProfile | null;
  onComplete?: (organizationId: string) => void;
}) {
  const { checkOrganizationTag, saveOrganizationSetup } = useAuth();
  const [setup, setSetup] = React.useState<OrganizationSetupDetails>(() => initial ?? EMPTY_SETUP);
  const [step, setStep] = React.useState(1);
  const [pending, setPending] = React.useState(false);
  const [currencyTouched, setCurrencyTouched] = React.useState(false);
  const [tagStatus, setTagStatus] = React.useState<"idle" | "checking" | "available" | "taken" | "invalid" | "error">("idle");
  const [error, setError] = React.useState<string | null>(null);
  const tag = setup.tag.trim().toLowerCase();
  const tagValid = /^[a-z0-9-]{3,20}$/.test(tag);

  React.useEffect(() => {
    setSetup(initial ?? EMPTY_SETUP);
    // An existing organization already chose its currency — never auto-change it.
    setCurrencyTouched(Boolean(initial?.currency));
  }, [initial]);

  React.useEffect(() => {
    if (!tagValid) {
      setTagStatus(tag ? "invalid" : "idle");
      return;
    }

    let active = true;
    setTagStatus("checking");
    const timer = window.setTimeout(async () => {
      const result = await checkOrganizationTag(tag, initial?.id);
      if (!active) return;
      setTagStatus(result.error ? "error" : result.available ? "available" : "taken");
    }, 350);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [checkOrganizationTag, initial?.id, tag, tagValid]);

  function update<K extends keyof OrganizationSetupDetails>(key: K, value: OrganizationSetupDetails[K]) {
    setSetup((current) => ({ ...current, [key]: value }));
    setError(null);
  }

  /**
   * NGN is the default currency ONLY for Nigeria; any other country keeps the
   * neutral USD default. The user can always override, and their choice sticks.
   */
  function handleCountryChange(value: string) {
    update("country", value);
    if (!currencyTouched) {
      update("currency", value.trim().toLowerCase() === "nigeria" ? "NGN" : "USD");
    }
  }

  function handleCurrencyChange(value: OrganizationSetupDetails["currency"]) {
    setCurrencyTouched(true);
    update("currency", value);
  }

  /**
   * Saves the organization. Existing `enabledFeatures` values are always passed
   * through untouched — old records keep loading, nothing is erased.
   */
  async function save(details?: OrganizationSetupDetails) {
    setPending(true);
    setError(null);
    const payload = details ?? setup;
    const result = await saveOrganizationSetup(
      { ...payload, tag, enabledFeatures: payload.enabledFeatures ?? [] },
      initial?.id,
    );
    setPending(false);
    if (result.error || !result.organizationId) {
      setError(result.error ?? "Organization setup could not be saved.");
      return;
    }
    onComplete?.(result.organizationId);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "onboarding" && step < 2) {
      setStep((current) => current + 1);
      return;
    }
    void save();
  }

  /** Step 2 is optional: skipping stores no target; Settings can add one later. */
  function handleSkipTarget() {
    void save({ ...setup, revenueTarget: 0 });
  }

  const settingsMode = mode === "settings";
  const tagMessage = tagStatus === "checking"
    ? "Checking availability..."
    : tagStatus === "available"
      ? "Tag is available"
      : tagStatus === "taken"
        ? "This tag is already in use"
        : tagStatus === "invalid"
          ? "Use 3-20 lowercase letters, numbers, or hyphens"
          : tagStatus === "error"
            ? "Could not check tag availability"
            : "Shown in your dashboard header";

  return (
    <form className="space-y-6" onSubmit={handleSubmit}>
      {mode === "onboarding" ? (
        <div>
          <div className="mb-3 flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>{step === 2 ? "Revenue target (optional)" : "Company setup"}</span>
            <span>Step {step} of 2</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5" aria-label={`Step ${step} of 2`}>
            {[1, 2].map((item) => (
              <span key={item} className={`h-1 rounded-full ${item <= step ? "bg-primary" : "bg-muted"}`} />
            ))}
          </div>
        </div>
      ) : null}

      {(settingsMode || step === 1) ? (
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="org-name" label="Company name">
            <Input id="org-name" value={setup.name} onChange={(event) => update("name", event.target.value)} maxLength={120} required />
          </Field>
          <Field id="org-tag" label="Company tag">
            <Input
              id="org-tag"
              value={setup.tag}
              onChange={(event) => update("tag", event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 20))}
              minLength={3}
              maxLength={20}
              pattern="[a-z0-9-]{3,20}"
              required
              aria-describedby="org-tag-status"
            />
            <p id="org-tag-status" aria-live="polite" className={`text-xs ${tagStatus === "available" ? "text-emerald-700" : tagStatus === "taken" || tagStatus === "invalid" || tagStatus === "error" ? "text-destructive" : "text-muted-foreground"}`}>
              {tagMessage}
            </p>
          </Field>
          <Field id="org-country" label="Country">
            <Input id="org-country" value={setup.country} onChange={(event) => handleCountryChange(event.target.value)} maxLength={80} required />
          </Field>
          <Field id="org-currency" label="Currency">
            <select id="org-currency" className={selectClass} value={setup.currency} onChange={(event) => handleCurrencyChange(event.target.value as OrganizationSetupDetails["currency"])}>
              <option value="NGN">NGN</option><option value="USD">USD</option>
            </select>
            <p className="text-xs text-muted-foreground">
              Defaults to NGN when the country is Nigeria; editable any time.
            </p>
          </Field>
          {settingsMode ? (
            <>
              <Field id="org-industry" label="Industry">
                <select id="org-industry" className={selectClass} value={setup.industry} onChange={(event) => update("industry", event.target.value)}>
                  {INDUSTRIES.map((industry) => <option key={industry}>{industry}</option>)}
                </select>
              </Field>
              <Field id="org-user-count" label="Expected number of sub-users">
                <Input id="org-user-count" type="number" min={0} step={1} value={setup.expectedSubUsers} onChange={(event) => update("expectedSubUsers", Number(event.target.value))} required />
              </Field>
            </>
          ) : null}
        </div>
      ) : null}

      {(settingsMode || step === 1) ? (
        <>
          <section className="space-y-4 border-t border-border pt-5" aria-labelledby="bank-settlement-heading">
            <div>
              <h3 id="bank-settlement-heading" className="text-sm font-semibold">Bank Settlement &amp; Invoicing Details</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Optional corporate payment details to include on invoices.
              </p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="org-bank-name" label="Bank Name">
                <Input
                  id="org-bank-name"
                  placeholder="Zenith Bank, GTBank, Providus"
                  value={setup.bankName}
                  onChange={(event) => update("bankName", event.target.value)}
                  maxLength={120}
                />
              </Field>
              <Field id="org-bank-account-name" label="Corporate Account Name">
                <Input
                  id="org-bank-account-name"
                  placeholder="Lakeside Technologies Ltd"
                  value={setup.bankAccountName}
                  onChange={(event) => update("bankAccountName", event.target.value)}
                  maxLength={120}
                />
              </Field>
              <Field id="org-bank-account-number" label="10-Digit NUBAN Account Number">
                <Input
                  id="org-bank-account-number"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{10}"
                  maxLength={10}
                  placeholder="0123456789"
                  value={setup.bankAccountNumber}
                  onChange={(event) => update("bankAccountNumber", event.target.value.replace(/\D/g, "").slice(0, 10))}
                  aria-describedby="org-bank-account-number-hint"
                />
                <p id="org-bank-account-number-hint" className="text-xs text-muted-foreground">
                  Leave blank if you do not want to display an account number.
                </p>
              </Field>
              <Field id="org-bank-payment-notes" label="Additional Payment Instructions">
                <textarea
                  id="org-bank-payment-notes"
                  className={`${selectClass} min-h-20 resize-y`}
                  value={setup.bankPaymentNotes}
                  onChange={(event) => update("bankPaymentNotes", event.target.value)}
                  maxLength={1000}
                  rows={3}
                />
              </Field>
            </div>
          </section>

          <section className="space-y-4 border-t border-border pt-5" aria-labelledby="email-config-heading">
            <div>
              <h3 id="email-config-heading" className="text-sm font-semibold">Email Configuration</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Configure how invitation emails are sent. Use Resend (default) or custom SMTP.
              </p>
            </div>
            <div className="space-y-4">
              <Field id="org-email-provider" label="Email Provider">
                <select id="org-email-provider" className={selectClass} value={setup.emailProvider} onChange={(event) => update("emailProvider", event.target.value as OrganizationSetupDetails["emailProvider"])}>
                  <option value="resend">Resend (default)</option>
                  <option value="smtp">Custom SMTP</option>
                </select>
              </Field>
              {setup.emailProvider === "smtp" ? (
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field id="org-smtp-host" label="SMTP Host">
                    <Input
                      id="org-smtp-host"
                      placeholder="smtp.example.com"
                      value={setup.smtpHost}
                      onChange={(event) => update("smtpHost", event.target.value)}
                      maxLength={120}
                    />
                  </Field>
                  <Field id="org-smtp-port" label="SMTP Port">
                    <Input
                      id="org-smtp-port"
                      type="number"
                      min={1}
                      max={65535}
                      step={1}
                      value={setup.smtpPort}
                      onChange={(event) => update("smtpPort", Number(event.target.value))}
                    />
                  </Field>
                  <Field id="org-smtp-user" label="SMTP Username">
                    <Input
                      id="org-smtp-user"
                      placeholder="user@example.com"
                      value={setup.smtpUser}
                      onChange={(event) => update("smtpUser", event.target.value)}
                      maxLength={120}
                    />
                  </Field>
                  <Field id="org-smtp-password" label="SMTP Password">
                    <Input
                      id="org-smtp-password"
                      type="password"
                      placeholder="••••••••"
                      value={setup.smtpPassword}
                      onChange={(event) => update("smtpPassword", event.target.value)}
                      autoComplete="current-password"
                    />
                  </Field>
                  <Field id="org-smtp-from" label="From Address">
                    <Input
                      id="org-smtp-from"
                      type="email"
                      placeholder="SalesFlow <noreply@company.com>"
                      value={setup.smtpFrom}
                      onChange={(event) => update("smtpFrom", event.target.value)}
                      maxLength={120}
                    />
                  </Field>
                  <Field id="org-smtp-secure" label="Use TLS/SSL">
                    <select id="org-smtp-secure" className={selectClass} value={String(setup.smtpSecure)} onChange={(event) => update("smtpSecure", event.target.value === "true")}>
                      <option value="true">Yes (recommended)</option>
                      <option value="false">No</option>
                    </select>
                  </Field>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Using Resend for invitation emails. Configure RESEND_API_KEY in your environment.
                </p>
              )}
            </div>
          </section>
        </>
      ) : null}

      {(settingsMode || step === 2) ? (
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="org-revenue-target" label="Revenue target">
            <Input id="org-revenue-target" type="number" min={0} step="0.01" value={setup.revenueTarget} onChange={(event) => update("revenueTarget", Number(event.target.value))} required />
            <p className="text-xs text-muted-foreground">Leave 0 to set a target later in Settings.</p>
          </Field>
          <Field id="org-period" label="Target period">
            <select id="org-period" className={selectClass} value={setup.targetPeriod} onChange={(event) => update("targetPeriod", event.target.value as OrganizationSetupDetails["targetPeriod"])}>
              <option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="annual">Annual</option>
            </select>
          </Field>
          {settingsMode ? (
            <>
              <Field id="org-transactions" label="Expected deals per month">
                <Input id="org-transactions" type="number" min={0} step={1} value={setup.expectedTransactionsPerMonth} onChange={(event) => update("expectedTransactionsPerMonth", Number(event.target.value))} required />
              </Field>
              <Field id="org-average-deal" label="Average deal size">
                <Input id="org-average-deal" type="number" min={0} step="0.01" value={setup.averageDealSize} onChange={(event) => update("averageDealSize", Number(event.target.value))} required />
              </Field>
              <Field id="org-team-type" label="Team type">
                <select id="org-team-type" className={selectClass} value={setup.teamType} onChange={(event) => update("teamType", event.target.value as OrganizationSetupDetails["teamType"])}>
                  <option value="field">Field sales</option><option value="inside">Inside sales</option><option value="agency">Agency</option>
                </select>
              </Field>
            </>
          ) : null}
        </div>
      ) : null}

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex flex-wrap gap-3">
        {mode === "onboarding" && step > 1 ? (
          <Button type="button" variant="outline" onClick={() => setStep((current) => current - 1)} disabled={pending}>
            <ArrowLeft /> Back
          </Button>
        ) : null}
        {mode === "onboarding" && step === 2 ? (
          <Button type="button" variant="outline" onClick={handleSkipTarget} disabled={pending}>
            Skip for now
          </Button>
        ) : null}
        <Button type="submit" className="ml-auto" disabled={pending || tagStatus !== "available"}>
          {pending ? "Saving..." : settingsMode ? "Save organization" : step === 2 ? "Create organization" : "Continue"}
          {settingsMode || step === 2 ? <Check /> : <ArrowRight />}
        </Button>
      </div>
    </form>
  );
}
