"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/use-toast";
import { getSupabaseClient } from "@/lib/supabase";
import type { OrganizationApprovalRules, PortalPaymentInstructions } from "@/lib/types";

interface ApprovalSettingsFormProps {
  organizationId: string;
}

interface FormValues {
  requireApprovalAboveAmount: string;
  requireApprovalAboveDiscountPct: string;
  maxInstallmentsWithoutApproval: string;
  autoApproveBelowThreshold: boolean;
  paymentInstructions: Required<PortalPaymentInstructions>;
}

interface ApprovalRuleRow {
  require_approval_above_amount: number | null;
  require_approval_above_discount_pct: number | null;
  max_installments_without_approval: number;
  auto_approve_below_threshold: boolean;
  payment_instructions: PortalPaymentInstructions;
}

const EMPTY_VALUES: FormValues = {
  requireApprovalAboveAmount: "",
  requireApprovalAboveDiscountPct: "",
  maxInstallmentsWithoutApproval: "3",
  autoApproveBelowThreshold: false,
  paymentInstructions: {
    bank_name: "",
    account_name: "",
    account_number: "",
    notes: "",
    payment_url: "",
    mobile_money: "",
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseApprovalRuleRow(value: unknown): ApprovalRuleRow | null {
  if (!isRecord(value) || !isRecord(value.payment_instructions)) return null;
  const amount = value.require_approval_above_amount;
  const discount = value.require_approval_above_discount_pct;
  const maxInstallments = value.max_installments_without_approval;
  if (
    (amount !== null && (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0))
    || (discount !== null && (typeof discount !== "number" || !Number.isFinite(discount) || discount < 0 || discount > 100))
    || typeof maxInstallments !== "number"
    || !Number.isInteger(maxInstallments)
    || maxInstallments < 1
    || maxInstallments > 24
    || typeof value.auto_approve_below_threshold !== "boolean"
  ) {
    return null;
  }

  const fields: (keyof PortalPaymentInstructions)[] = [
    "bank_name",
    "account_name",
    "account_number",
    "notes",
    "payment_url",
    "mobile_money",
  ];
  const paymentInstructions: PortalPaymentInstructions = {};
  for (const field of fields) {
    const entry = value.payment_instructions[field];
    if (entry === undefined || entry === null) continue;
    if (typeof entry !== "string") return null;
    paymentInstructions[field] = entry;
  }

  return {
    require_approval_above_amount: amount,
    require_approval_above_discount_pct: discount,
    max_installments_without_approval: maxInstallments,
    auto_approve_below_threshold: value.auto_approve_below_threshold,
    payment_instructions: paymentInstructions,
  };
}

function formValuesFromRow(row: ApprovalRuleRow): FormValues {
  return {
    requireApprovalAboveAmount:
      row.require_approval_above_amount === null ? "" : String(row.require_approval_above_amount),
    requireApprovalAboveDiscountPct:
      row.require_approval_above_discount_pct === null
        ? ""
        : String(row.require_approval_above_discount_pct),
    maxInstallmentsWithoutApproval: String(row.max_installments_without_approval),
    autoApproveBelowThreshold: row.auto_approve_below_threshold,
    paymentInstructions: {
      ...EMPTY_VALUES.paymentInstructions,
      ...row.payment_instructions,
    },
  };
}

function optionalNumber(value: string, label: string, max?: number): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${label} must be a non-negative number.`);
  }
  if (max !== undefined && parsed > max) {
    throw new Error(`${label} must be between 0 and ${max}.`);
  }
  return parsed;
}

function validateForm(
  organizationId: string,
  values: FormValues,
): OrganizationApprovalRules {
  const maxInstallments = Number(values.maxInstallmentsWithoutApproval);
  if (!Number.isInteger(maxInstallments) || maxInstallments < 1 || maxInstallments > 24) {
    throw new Error("The installment approval limit must be a whole number between 1 and 24.");
  }

  const paymentUrl = values.paymentInstructions.payment_url.trim();
  if (paymentUrl) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(paymentUrl);
    } catch {
      throw new Error("The payment URL must be a valid HTTPS address.");
    }
    if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
      throw new Error("The payment URL must be a valid HTTPS address.");
    }
  }

  const paymentInstructions: PortalPaymentInstructions = {
    bank_name: values.paymentInstructions.bank_name.trim() || undefined,
    account_name: values.paymentInstructions.account_name.trim() || undefined,
    account_number: values.paymentInstructions.account_number.trim() || undefined,
    notes: values.paymentInstructions.notes.trim() || undefined,
    payment_url: paymentUrl || undefined,
    mobile_money: values.paymentInstructions.mobile_money.trim() || undefined,
  };

  return {
    organizationId,
    requireApprovalAboveAmount: optionalNumber(
      values.requireApprovalAboveAmount,
      "The invoice amount threshold",
    ),
    requireApprovalAboveDiscountPct: optionalNumber(
      values.requireApprovalAboveDiscountPct,
      "The discount threshold",
      100,
    ),
    maxInstallmentsWithoutApproval: maxInstallments,
    autoApproveBelowThreshold: values.autoApproveBelowThreshold,
    paymentInstructions,
  };
}

export function ApprovalSettingsForm({ organizationId }: ApprovalSettingsFormProps) {
  const [values, setValues] = React.useState<FormValues>(EMPTY_VALUES);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data, error: loadError } = await getSupabaseClient()
          .from("organization_approval_rules")
          .select(
            "require_approval_above_amount, require_approval_above_discount_pct, max_installments_without_approval, auto_approve_below_threshold, payment_instructions",
          )
          .eq("organization_id", organizationId)
          .maybeSingle();

        if (!active) return;
        if (loadError) {
          setError(`Approval settings could not be loaded: ${loadError.message}`);
        } else {
          const row = parseApprovalRuleRow(data);
          if (!row) {
            setError("Approval settings returned an unexpected database response.");
          } else {
            setValues(formValuesFromRow(row));
          }
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? `Approval settings could not be loaded: ${loadError.message}`
              : "Approval settings could not be loaded.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [organizationId]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const settings = validateForm(organizationId, values);
      const { error: saveError } = await getSupabaseClient()
        .from("organization_approval_rules")
        .upsert(
          {
            organization_id: organizationId,
            require_approval_above_amount: settings.requireApprovalAboveAmount,
            require_approval_above_discount_pct: settings.requireApprovalAboveDiscountPct,
            max_installments_without_approval: settings.maxInstallmentsWithoutApproval,
            auto_approve_below_threshold: settings.autoApproveBelowThreshold,
            payment_instructions: settings.paymentInstructions,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "organization_id" },
        );

      if (saveError) throw new Error(saveError.message);
      toast({ title: "Approval and payment settings saved.", variant: "success" });
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Approval and payment settings could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  function updateInstruction(
    field: keyof PortalPaymentInstructions,
    value: string,
  ) {
    setValues((current) => ({
      ...current,
      paymentInstructions: { ...current.paymentInstructions, [field]: value },
    }));
  }

  if (loading) {
    return <p className="text-sm text-muted-foreground">Loading approval settings…</p>;
  }

  return (
    <form className="space-y-6" onSubmit={handleSubmit}>
      <section className="space-y-4">
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight">Invoice approval guardrails</h2>
          <p className="mt-1 text-[13px] text-muted-foreground">
            These thresholds are evaluated in PostgreSQL when an invoice is submitted.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="approval-amount-threshold">Require approval above amount</Label>
            <Input
              id="approval-amount-threshold"
              type="number"
              min="0"
              step="0.01"
              value={values.requireApprovalAboveAmount}
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  requireApprovalAboveAmount: event.target.value,
                }))
              }
              placeholder="No amount threshold"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="approval-discount-threshold">Require approval above discount (%)</Label>
            <Input
              id="approval-discount-threshold"
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={values.requireApprovalAboveDiscountPct}
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  requireApprovalAboveDiscountPct: event.target.value,
                }))
              }
              placeholder="No discount threshold"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="approval-installment-limit">Installments allowed without approval</Label>
            <Input
              id="approval-installment-limit"
              type="number"
              min="1"
              max="24"
              step="1"
              required
              value={values.maxInstallmentsWithoutApproval}
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  maxInstallmentsWithoutApproval: event.target.value,
                }))
              }
            />
          </div>
        </div>
        <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-primary"
            checked={values.autoApproveBelowThreshold}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                autoApproveBelowThreshold: event.target.checked,
              }))
            }
          />
          <span>
            <span className="font-medium">Auto-approve below configured thresholds</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              Applies only when the submitted invoice is below every configured threshold.
            </span>
          </span>
        </label>
      </section>

      <section className="space-y-4 border-t border-border pt-5">
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight">Client payment instructions</h2>
          <p className="mt-1 text-[13px] text-muted-foreground">
            These details appear on active public invoice portals.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="payment-bank-name">Bank name</Label>
            <Input id="payment-bank-name" maxLength={120} value={values.paymentInstructions.bank_name} onChange={(event) => updateInstruction("bank_name", event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-account-name">Account name</Label>
            <Input id="payment-account-name" maxLength={120} value={values.paymentInstructions.account_name} onChange={(event) => updateInstruction("account_name", event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-account-number">Account number</Label>
            <Input id="payment-account-number" maxLength={80} value={values.paymentInstructions.account_number} onChange={(event) => updateInstruction("account_number", event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-mobile-money">Mobile money / local rail</Label>
            <Input id="payment-mobile-money" maxLength={160} value={values.paymentInstructions.mobile_money} onChange={(event) => updateInstruction("mobile_money", event.target.value)} />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="payment-url">Payment page URL (HTTPS only)</Label>
            <Input id="payment-url" type="url" maxLength={500} value={values.paymentInstructions.payment_url} onChange={(event) => updateInstruction("payment_url", event.target.value)} placeholder="https://…" />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="payment-notes">Additional instructions</Label>
            <Textarea id="payment-notes" maxLength={2000} value={values.paymentInstructions.notes} onChange={(event) => updateInstruction("notes", event.target.value)} />
          </div>
        </div>
      </section>

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" disabled={saving}>
        {saving ? "Saving…" : "Save approval and payment settings"}
      </Button>
    </form>
  );
}
