"use client";

import * as React from "react";
import { Banknote, CalendarClock, FileText, ReceiptText, ShieldCheck, Wallet } from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { EmptyState } from "@/components/dashboard/empty-state";
import { usePipeline } from "@/components/dashboard/pipeline-provider";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/use-toast";
import {
  buildInstallmentSchedule,
  dueDateForTerms,
  installmentStates,
  MAX_INSTALLMENTS,
  PAYMENT_TERM_OPTIONS,
  paymentTermsLabel,
  type PaymentTermsKey,
} from "@/lib/invoice-terms";
import { getSupabaseClient } from "@/lib/supabase";
import type { InvoiceInstallment, InvoiceStatus, PaymentRecord, PaymentTerms } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";

const isoToday = () => new Date().toISOString().slice(0, 10);

const STATUS_LABELS: Record<InvoiceStatus, string> = {
  pending_approval: "Awaiting approval",
  approved: "Approved",
  sent: "Sent",
  part_paid: "Part paid",
  paid: "Paid",
  rejected: "Rejected",
};

const STATUS_VARIANTS: Record<InvoiceStatus, BadgeProps["variant"]> = {
  pending_approval: "warning",
  approved: "outline",
  sent: "outline",
  part_paid: "warning",
  paid: "success",
  rejected: "danger",
};

const PAYMENT_METHODS = [
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
];

interface InvoiceRow {
  id: string;
  opportunityId: string;
  invoiceNumber: string;
  description: string;
  totalAmount: number;
  amountPaid: number;
  dueDate: string;
  issuedAt: string;
  paymentTerms: PaymentTerms;
  status: InvoiceStatus;
}

const INSTALLMENT_LABELS: Record<string, string> = {
  paid: "Paid",
  overdue: "Overdue",
  due: "Due today",
  upcoming: "Upcoming",
};

function balanceOf(invoice: InvoiceRow): number {
  return Math.max(invoice.totalAmount - invoice.amountPaid, 0);
}

export function InvoicesView() {
  const { organizationId, membershipRole } = useAuth();
  const { opportunities, currency } = usePipeline();
  const canManage = membershipRole === "owner" || membershipRole === "admin" || membershipRole === "finance";

  const [invoices, setInvoices] = React.useState<InvoiceRow[]>([]);
  const [payments, setPayments] = React.useState<PaymentRecord[]>([]);
  const [installments, setInstallments] = React.useState<InvoiceInstallment[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [amount, setAmount] = React.useState("");
  const [paidAt, setPaidAt] = React.useState(isoToday);
  const [method, setMethod] = React.useState("bank_transfer");
  const [reference, setReference] = React.useState("");
  const [note, setNote] = React.useState("");
  const [termsInvoiceId, setTermsInvoiceId] = React.useState<string | null>(null);
  const [terms, setTerms] = React.useState<PaymentTermsKey>("net_30");
  const [installmentCount, setInstallmentCount] = React.useState("3");
  const [firstDue, setFirstDue] = React.useState(isoToday);
  const [termsError, setTermsError] = React.useState<string | null>(null);
  const [termsSaving, setTermsSaving] = React.useState(false);

  const companyById = React.useMemo(
    () => new Map(opportunities.map((opportunity) => [opportunity.id, opportunity.company])),
    [opportunities],
  );

  const load = React.useCallback(async () => {
    if (!organizationId) {
      setIsLoading(false);
      return;
    }
    const supabase = getSupabaseClient();
    const [invoiceResult, paymentResult, installmentResult] = await Promise.all([
      supabase
        .from("invoices")
        .select(
          "id, opportunity_id, invoice_number, description, total_amount, amount_paid, due_date, payment_terms, created_at, status",
        )
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false }),
      supabase
        .from("payments")
        .select("id, organization_id, invoice_id, amount, paid_at, method, reference, note, recorded_by, created_at")
        .eq("organization_id", organizationId)
        .order("paid_at", { ascending: false }),
      supabase
        .from("invoice_installments")
        .select("id, invoice_id, sequence, due_date, amount")
        .eq("organization_id", organizationId)
        .order("sequence", { ascending: true }),
    ]);

    if (invoiceResult.error || paymentResult.error || installmentResult.error) {
      setLoadError(
        invoiceResult.error?.message
          ?? paymentResult.error?.message
          ?? installmentResult.error?.message
          ?? "Invoices could not load. Apply the finance database patch, then reload.",
      );
    } else {
      setLoadError(null);
    }

    setInvoices(
      ((invoiceResult.data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        opportunityId: String(row.opportunity_id),
        invoiceNumber: String(row.invoice_number),
        description: String(row.description ?? ""),
        totalAmount: Number(row.total_amount ?? row.amount ?? 0),
        amountPaid: Number(row.amount_paid ?? 0),
        dueDate: String(row.due_date ?? ""),
        issuedAt: String(row.created_at ?? "").slice(0, 10),
        paymentTerms: String(row.payment_terms ?? "net_30") as PaymentTerms,
        status: String(row.status) as InvoiceStatus,
      })),
    );
    setInstallments(
      ((installmentResult.data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        invoiceId: String(row.invoice_id),
        sequence: Number(row.sequence ?? 0),
        dueDate: String(row.due_date ?? ""),
        amount: Number(row.amount ?? 0),
      })),
    );
    setPayments(
      ((paymentResult.data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        organizationId: String(row.organization_id),
        invoiceId: String(row.invoice_id),
        amount: Number(row.amount ?? 0),
        paidAt: String(row.paid_at ?? ""),
        method: String(row.method ?? "bank_transfer"),
        reference: row.reference ? String(row.reference) : undefined,
        note: row.note ? String(row.note) : undefined,
        recordedBy: String(row.recorded_by),
        createdAt: String(row.created_at ?? ""),
      })),
    );
    setIsLoading(false);
  }, [organizationId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const selected = selectedId ? invoices.find((invoice) => invoice.id === selectedId) ?? null : null;
  const selectedPayments = React.useMemo(
    () => payments.filter((payment) => payment.invoiceId === selectedId),
    [payments, selectedId],
  );

  const termsInvoice = termsInvoiceId
    ? invoices.find((invoice) => invoice.id === termsInvoiceId) ?? null
    : null;

  const scheduleFor = React.useCallback(
    (invoiceId: string) => installments.filter((row) => row.invoiceId === invoiceId),
    [installments],
  );

  const selectedSchedule = selected ? scheduleFor(selected.id) : [];
  const selectedStates = installmentStates(
    selectedSchedule.map((row) => ({
      sequence: row.sequence,
      dueDate: row.dueDate,
      amount: row.amount,
    })),
    selected?.amountPaid ?? 0,
    isoToday(),
  );

  const termsPreview = termsInvoice
    ? terms === "installments"
      ? buildInstallmentSchedule(balanceOf(termsInvoice), Number(installmentCount), firstDue)
      : []
    : [];

  const totals = React.useMemo(
    () =>
      invoices.reduce(
        (sum, invoice) => ({
          billed: sum.billed + invoice.totalAmount,
          received: sum.received + invoice.amountPaid,
          outstanding: sum.outstanding + balanceOf(invoice),
        }),
        { billed: 0, received: 0, outstanding: 0 },
      ),
    [invoices],
  );

  const openInvoice = (invoice: InvoiceRow) => {
    setSelectedId(invoice.id);
    setAmount(String(balanceOf(invoice) || ""));
    setPaidAt(isoToday());
    setMethod("bank_transfer");
    setReference("");
    setNote("");
    setFormError(null);
  };

  const openTerms = (invoice: InvoiceRow) => {
    setTermsInvoiceId(invoice.id);
    setTerms(invoice.paymentTerms);
    setInstallmentCount("3");
    setFirstDue(invoice.dueDate || isoToday());
    setTermsError(null);
  };

  const saveTerms = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!termsInvoice) return;
    const count = Number(installmentCount);
    if (terms === "installments" && (!Number.isFinite(count) || count < 1 || count > MAX_INSTALLMENTS)) {
      setTermsError(`Choose between 1 and ${MAX_INSTALLMENTS} installments.`);
      return;
    }
    if (terms === "installments" && !firstDue) {
      setTermsError("Choose the date of the first installment.");
      return;
    }

    setTermsSaving(true);
    setTermsError(null);
    const dueDate =
      terms === "installments"
        ? firstDue
        : dueDateForTerms(terms, termsInvoice.issuedAt || isoToday());
    const { error } = await getSupabaseClient().rpc("set_invoice_payment_terms", {
      p_invoice_id: termsInvoice.id,
      p_terms: terms,
      p_first_due: dueDate,
      p_count: terms === "installments" ? Math.trunc(count) : 1,
    });
    setTermsSaving(false);

    if (error) {
      setTermsError(error.message);
      return;
    }

    toast({
      title: terms === "installments" ? "Installment plan saved." : "Payment terms saved.",
      description:
        terms === "installments"
          ? `${termsInvoice.invoiceNumber} now runs in ${Math.trunc(count)} monthly installments from ${firstDue}.`
          : `${termsInvoice.invoiceNumber} is due on ${dueDate}.`,
      variant: "success",
    });
    setTermsInvoiceId(null);
    await load();
  };

  const recordPayment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !organizationId) return;
    const value = Number(amount.replace(/[^0-9.]/g, ""));
    const due = balanceOf(selected);

    if (!Number.isFinite(value) || value <= 0) {
      setFormError("Enter a payment amount above zero.");
      return;
    }
    if (value > due) {
      setFormError(`The payment is more than the balance of ${formatCurrency(due, currency)}.`);
      return;
    }

    setIsSaving(true);
    setFormError(null);
    const { data, error } = await getSupabaseClient().rpc("record_invoice_payment", {
      p_invoice_id: selected.id,
      p_amount: value,
      p_paid_at: paidAt,
      p_method: method,
      p_reference: reference.trim() || null,
      p_note: note.trim() || null,
    });
    setIsSaving(false);

    if (error) {
      setFormError(error.message);
      return;
    }

    const result = (data ?? {}) as { balance?: number; status?: string };
    const balance = Number(result.balance ?? Math.max(due - value, 0));
    toast({
      title: balance > 0 ? "Part payment recorded." : "Invoice paid in full.",
      description:
        balance > 0
          ? `${formatCurrency(balance, currency)} is still due on ${selected.invoiceNumber}.`
          : `${selected.invoiceNumber} is settled. The deal is now Closed Won.`,
      variant: "success",
    });
    setSelectedId(null);
    window.dispatchEvent(new Event("salesflow:data-changed"));
    await load();
  };

  if (!canManage) {
    return (
      <EmptyState
        title="Finance access required"
        description="Only finance, an admin or the owner can see invoices and record payments."
        icon={ShieldCheck}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-[26px] font-bold leading-tight tracking-tight sm:text-[28px]">Invoices</h1>
        <p className="max-w-2xl text-[13px] leading-relaxed text-muted-foreground sm:text-sm">
          Every invoice your team sends. Match a payment to its invoice. The deal moves to
          Closed Won as soon as money is recorded.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
            Invoiced
          </p>
          <p className="mt-2 text-2xl font-bold tabular">{formatCurrency(totals.billed, currency)}</p>
        </Card>
        <Card className="p-4">
          <p className="flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
            Received
          </p>
          <p className="mt-2 text-2xl font-bold tabular">{formatCurrency(totals.received, currency)}</p>
        </Card>
        <Card className="p-4">
          <p className="flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
            Balance due
          </p>
          <p className="mt-2 text-2xl font-bold tabular">{formatCurrency(totals.outstanding, currency)}</p>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center border-b border-border px-5 py-4">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-[15px] font-semibold tracking-tight">All invoices</h2>
            <span className="text-2xs text-muted-foreground">{invoices.length}</span>
          </div>
        </div>

        {loadError ? (
          <p role="alert" className="px-5 py-3 text-sm text-destructive">
            {loadError}
          </p>
        ) : null}

        {isLoading ? (
          <p className="px-5 py-8 text-sm text-muted-foreground">Loading invoices…</p>
        ) : loadError ? (
          <p className="px-5 py-8 text-sm text-muted-foreground">
            The invoice list is not ready yet. Fix the problem above, then reload.
          </p>
        ) : invoices.length === 0 ? (
          <EmptyState
            title="No invoices yet"
            description="An invoice appears here after a sales rep creates one for a deal."
            icon={ReceiptText}
          />
        ) : (
          <ul className="divide-y divide-border">
            {invoices.map((invoice) => {
              const balance = balanceOf(invoice);
              const canRecord = invoice.status !== "pending_approval" && invoice.status !== "rejected";

              return (
                <li key={invoice.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">
                      {companyById.get(invoice.opportunityId) ?? "Deal"} · {invoice.invoiceNumber}
                    </p>
                    <p className="mt-0.5 text-2xs text-muted-foreground">
                      {invoice.description} · {paymentTermsLabel(invoice.paymentTerms)} · due{" "}
                      {invoice.dueDate || "not set"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatCurrency(invoice.amountPaid, currency)} paid of{" "}
                      {formatCurrency(invoice.totalAmount, currency)}
                      {balance > 0 ? ` · ${formatCurrency(balance, currency)} balance due` : " · settled"}
                    </p>
                  </div>

                  <Badge variant={STATUS_VARIANTS[invoice.status]} className="shrink-0">
                    {STATUS_LABELS[invoice.status] ?? invoice.status}
                  </Badge>

                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!canRecord || balance <= 0}
                    onClick={() => openTerms(invoice)}
                  >
                    <CalendarClock />
                    Terms
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!canRecord || balance <= 0}
                    onClick={() => openInvoice(invoice)}
                  >
                    <Banknote />
                    Record payment
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
      >
        <DialogContent className="max-w-lg">
          {selected ? (
            <>
              <DialogHeader>
                <DialogTitle>Record payment</DialogTitle>
                <DialogDescription>
                  {companyById.get(selected.opportunityId) ?? "Deal"} · {selected.invoiceNumber} ·{" "}
                  {formatCurrency(balanceOf(selected), currency)} balance due
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3">
                <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Invoice total</span>
                    <span className="tabular">{formatCurrency(selected.totalAmount, currency)}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Already paid</span>
                    <span className="tabular">{formatCurrency(selected.amountPaid, currency)}</span>
                  </div>
                  <div className="mt-1 flex justify-between gap-4 border-t border-border pt-1 font-semibold">
                    <span>Balance due</span>
                    <span className="tabular">{formatCurrency(balanceOf(selected), currency)}</span>
                  </div>
                </div>

                <form className="space-y-3" onSubmit={recordPayment} noValidate>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="payment-amount">Amount received</Label>
                      <Input
                        id="payment-amount"
                        inputMode="decimal"
                        value={amount}
                        onChange={(event) => setAmount(event.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="payment-date">Date received</Label>
                      <Input
                        id="payment-date"
                        type="date"
                        value={paidAt}
                        onChange={(event) => setPaidAt(event.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="payment-method">Method</Label>
                    <select
                      id="payment-method"
                      className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                      value={method}
                      onChange={(event) => setMethod(event.target.value)}
                    >
                      {PAYMENT_METHODS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="payment-reference">Reference (optional)</Label>
                    <Input
                      id="payment-reference"
                      value={reference}
                      onChange={(event) => setReference(event.target.value)}
                      placeholder="Bank reference or receipt number"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="payment-note">Note (optional)</Label>
                    <Textarea
                      id="payment-note"
                      rows={2}
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="Anything the sales rep should know"
                    />
                  </div>

                  {formError ? (
                    <p role="alert" className="text-sm text-destructive">
                      {formError}
                    </p>
                  ) : null}

                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setSelectedId(null)}
                      disabled={isSaving}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" disabled={isSaving}>
                      {isSaving ? "Saving..." : "Save payment"}
                    </Button>
                  </DialogFooter>
                </form>

                {selectedSchedule.length > 0 ? (
                  <div className="border-t border-border pt-3">
                    <h3 className="text-2xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                      Installment plan ({selectedSchedule.length})
                    </h3>
                    <ul className="mt-2 space-y-1.5">
                      {selectedSchedule.map((row, index) => (
                        <li key={row.id} className="flex items-center justify-between gap-3 text-xs">
                          <span className="text-muted-foreground">
                            {row.sequence}. {row.dueDate}
                          </span>
                          <span className="flex items-center gap-2">
                            <span className="font-medium tabular">{formatCurrency(row.amount, currency)}</span>
                            <Badge
                              variant={
                                selectedStates[index] === "paid"
                                  ? "success"
                                  : selectedStates[index] === "overdue"
                                    ? "danger"
                                    : selectedStates[index] === "due"
                                      ? "warning"
                                      : "secondary"
                              }
                            >
                              {INSTALLMENT_LABELS[selectedStates[index]] ?? selectedStates[index]}
                            </Badge>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="border-t border-border pt-3">
                  <h3 className="text-2xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                    Payment history ({selectedPayments.length})
                  </h3>
                  {selectedPayments.length === 0 ? (
                    <p className="mt-2 text-xs text-muted-foreground">No payments yet.</p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {selectedPayments.map((payment) => (
                        <li key={payment.id} className="flex items-start justify-between gap-3 text-xs">
                          <span className="text-muted-foreground">
                            {payment.paidAt} ·{" "}
                            {PAYMENT_METHODS.find((option) => option.value === payment.method)?.label
                              ?? payment.method}
                            {payment.reference ? ` · ${payment.reference}` : ""}
                          </span>
                          <span className="shrink-0 font-medium tabular">
                            {formatCurrency(payment.amount, currency)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(termsInvoice)}
        onOpenChange={(open) => {
          if (!open) setTermsInvoiceId(null);
        }}
      >
        <DialogContent className="max-w-lg">
          {termsInvoice ? (
            <>
              <DialogHeader>
                <DialogTitle>Payment terms</DialogTitle>
                <DialogDescription>
                  {companyById.get(termsInvoice.opportunityId) ?? "Deal"} ·{" "}
                  {termsInvoice.invoiceNumber} · {formatCurrency(balanceOf(termsInvoice), currency)}{" "}
                  balance due
                </DialogDescription>
              </DialogHeader>

              <form className="space-y-3" onSubmit={saveTerms} noValidate>
                <div className="space-y-1.5">
                  <Label htmlFor="terms-select">Terms</Label>
                  <select
                    id="terms-select"
                    className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                    value={terms}
                    onChange={(event) => setTerms(event.target.value as PaymentTermsKey)}
                  >
                    {PAYMENT_TERM_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-2xs text-muted-foreground">
                    The due date is counted from the day the invoice was created.
                  </p>
                </div>

                {terms === "installments" ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="terms-count">Number of installments</Label>
                      <Input
                        id="terms-count"
                        type="number"
                        min="1"
                        max={MAX_INSTALLMENTS}
                        value={installmentCount}
                        onChange={(event) => setInstallmentCount(event.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="terms-first-due">First payment date</Label>
                      <Input
                        id="terms-first-due"
                        type="date"
                        value={firstDue}
                        onChange={(event) => setFirstDue(event.target.value)}
                        required
                      />
                    </div>
                  </div>
                ) : null}

                {termsPreview.length > 0 ? (
                  <div className="rounded-lg border border-border bg-muted/30 p-3">
                    <p className="text-2xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                      Plan preview
                    </p>
                    <ul className="mt-2 space-y-1">
                      {termsPreview.map((row) => (
                        <li key={row.sequence} className="flex justify-between gap-3 text-xs">
                          <span className="text-muted-foreground">
                            {row.sequence}. {row.dueDate}
                          </span>
                          <span className="font-medium tabular">{formatCurrency(row.amount, currency)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {termsError ? (
                  <p role="alert" className="text-sm text-destructive">
                    {termsError}
                  </p>
                ) : null}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setTermsInvoiceId(null)}
                    disabled={termsSaving}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={termsSaving}>
                    {termsSaving ? "Saving..." : "Save terms"}
                  </Button>
                </DialogFooter>
              </form>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
