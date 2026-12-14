"use client";

import { Check } from "lucide-react";
import * as React from "react";

import {
  useAuth,
  type OrganizationProfile,
  type OrganizationSetupDetails,
} from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callTeamRoute } from "@/lib/team-api";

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
  currency: "NGN",
  targetPeriod: "monthly",
  expectedTransactionsPerMonth: 0,
  averageDealSize: 0,
  teamType: "inside",
  enabledFeatures: [],
  bankName: "",
  bankAccountName: "",
  bankAccountNumber: "",
  bankPaymentNotes: "",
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
  const settingsMode = mode === "settings";
  const [setup, setSetup] = React.useState<OrganizationSetupDetails>(() => initial ?? EMPTY_SETUP);
  const [pending, setPending] = React.useState(false);
  const [tagStatus, setTagStatus] = React.useState<"idle" | "checking" | "available" | "taken" | "invalid" | "error">("idle");
  const [error, setError] = React.useState<string | null>(null);
  const [inviteRows, setInviteRows] = React.useState<
    { email: string; role: "admin" | "finance" | "sales_rep" }[]
  >([]);
  const tag = setup.tag.trim().toLowerCase();
  const tagValid = /^[a-z0-9-]{3,20}$/.test(tag);

  React.useEffect(() => {
    setSetup(initial ?? EMPTY_SETUP);
  }, [initial]);

  React.useEffect(() => {
    if (mode !== "settings") return;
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
  }, [checkOrganizationTag, initial?.id, mode, tag, tagValid]);

  function update<K extends keyof OrganizationSetupDetails>(key: K, value: OrganizationSetupDetails[K]) {
    setSetup((current) => ({ ...current, [key]: value }));
    setError(null);
  }

  function handleCurrencyChange(value: OrganizationSetupDetails["currency"]) {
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
    const organizationTag = settingsMode
      ? tag
      : `org-${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
    const result = await saveOrganizationSetup(
      { ...payload, tag: organizationTag, enabledFeatures: payload.enabledFeatures ?? [] },
      initial?.id,
    );
    if (result.error || !result.organizationId) {
      setPending(false);
      setError(result.error ?? "Organization setup could not be saved.");
      return;
    }

    if (!settingsMode) {
      // Guard against a non-UUID organization id. The invite route rejects
      // anything else with 400, and these invites are optional, so skip them
      // rather than producing stray errors in the network log.
      const organizationId = result.organizationId;
      const isUuid = typeof organizationId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(organizationId);
      if (isUuid) {
        const validInvites = inviteRows.filter((row) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email.trim()));
        for (const invite of validInvites) {
          try {
            await callTeamRoute("/api/team/invite", {
              organizationId,
              email: invite.email.trim().toLowerCase(),
              fullName: "",
              role: invite.role,
              personalTarget: 0,
              targetPeriod: "monthly",
              skipEmail: true,
            });
          } catch {
            // Optional invites must not block onboarding completion.
          }
        }
      }
    }

    setPending(false);
    onComplete?.(result.organizationId);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save();
  }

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
      {!settingsMode ? (
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="org-name" label="Company name">
            <Input id="org-name" value={setup.name} onChange={(event) => update("name", event.target.value)} maxLength={120} required />
          </Field>
          <Field id="org-country" label="Country">
            <Input id="org-country" value={setup.country} onChange={(event) => update("country", event.target.value)} maxLength={80} required />
          </Field>
          <Field id="org-industry" label="Industry">
            <select id="org-industry" className={selectClass} value={setup.industry} onChange={(event) => update("industry", event.target.value)}>
              {INDUSTRIES.map((industry) => <option key={industry}>{industry}</option>)}
            </select>
          </Field>
          <Field id="org-currency" label="Workspace currency">
            <select id="org-currency" className={selectClass} value={setup.currency} onChange={(event) => handleCurrencyChange(event.target.value as OrganizationSetupDetails["currency"])}>
              <option value="NGN">NGN</option><option value="USD">USD</option>
            </select>
          </Field>
          <Field id="org-user-count" label="Expected number of sub-users">
            <Input id="org-user-count" type="number" min={0} step={1} value={setup.expectedSubUsers} onChange={(event) => update("expectedSubUsers", Number(event.target.value))} required />
          </Field>
          <Field id="org-revenue-target" label="Revenue target">
            <Input id="org-revenue-target" type="number" min={0} step="0.01" value={setup.revenueTarget} onChange={(event) => update("revenueTarget", Number(event.target.value))} required />
            <p className="text-xs text-muted-foreground">Leave 0 to set a target later in Settings.</p>
          </Field>
          <Field id="org-period" label="Target period">
            <select id="org-period" className={selectClass} value={setup.targetPeriod} onChange={(event) => update("targetPeriod", event.target.value as OrganizationSetupDetails["targetPeriod"])}>
              <option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="annual">Annual</option>
            </select>
          </Field>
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
        </div>
      ) : null}

      {settingsMode ? (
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
            <Input id="org-country" value={setup.country} onChange={(event) => update("country", event.target.value)} maxLength={80} />
          </Field>
          <Field id="org-currency" label="Currency">
            <select id="org-currency" className={selectClass} value={setup.currency} onChange={(event) => handleCurrencyChange(event.target.value as OrganizationSetupDetails["currency"])}>
              <option value="NGN">NGN</option><option value="USD">USD</option>
            </select>
            <p className="text-xs text-muted-foreground">Workspace currency. You can change it at any time.</p>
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

      {settingsMode ? (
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

        </>
      ) : null}

      {settingsMode ? (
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

      {!settingsMode ? (
        <section className="space-y-3 border-t border-border pt-5">
          <div>
            <h3 className="text-sm font-semibold">Invite team members (optional)</h3>
            <p className="mt-1 text-xs text-muted-foreground">Add emails now. Choose admin, finance or sales rep for each. You can skip this and invite later.</p>
          </div>
          <div className="space-y-2">
            {inviteRows.map((row, index) => (
              <div key={index} className="flex flex-wrap items-center gap-2">
                <Input
                  type="email"
                  placeholder="teammate@company.com"
                  value={row.email}
                  onChange={(event) => {
                    const next = [...inviteRows];
                    next[index] = { ...next[index], email: event.target.value };
                    setInviteRows(next);
                  }}
                  className="flex-1"
                />
                <select
                  className={selectClass}
                  value={row.role}
                  onChange={(event) => {
                    const next = [...inviteRows];
                    next[index] = {
                      ...next[index],
                      role: event.target.value as "admin" | "finance" | "sales_rep",
                    };
                    setInviteRows(next);
                  }}
                >
                  <option value="admin">Admin</option>
                  <option value="finance">Finance</option>
                  <option value="sales_rep">Sales rep</option>
                </select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setInviteRows(inviteRows.filter((_, i) => i !== index))}
                >
                  Remove
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setInviteRows([...inviteRows, { email: "", role: "sales_rep" }])}
            >
              Add email
            </Button>
          </div>
        </section>
      ) : null}

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" className="ml-auto" disabled={pending || (settingsMode && tagStatus !== "available")}>
          {pending ? "Saving..." : settingsMode ? "Save organization" : "Create workspace"}
          <Check />
        </Button>
      </div>
    </form>
  );
}
