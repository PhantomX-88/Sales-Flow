"use client";

import * as React from "react";
import {
  Ban,
  Banknote,
  BellRing,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  MoreHorizontal,
  Printer,
  ReceiptText,
  Search,
  ShieldCheck,
  Wallet,
} from "lucide-react";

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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/use-toast";
import {
  balanceOf as balanceOfInvoice,
  buildPaymentReminder,
  INVOICE_FILTERS,
  invoiceCsvRows,
  invoiceDisplayStatus,
  invoiceStatusText,
  isInvoiceOverdue,
  matchesInvoiceFilter,
  paymentCsvRows,
  reminderMailtoLink,
  type InvoiceFilterKey,
} from "@/lib/finance";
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
import { buildCsv, downloadCsv, formatCurrency } from "@/lib/utils";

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

const PAGE_SIZE = 8;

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

function methodLabel(value: string): string {
  return PAYMENT_METHODS.find((option) => option.value === value)?.label ?? value;
}

function activePayments(payments: PaymentRecord[], invoiceId: string): PaymentRecord[] {
  return payments.filter((payment) => payment.invoiceId === invoiceId && !payment.voidedAt);
}

export function InvoicesView() {
  const { organizationId, membershipRole } = useAuth();
  const { opportunities, currency } = usePipeline();
  const canManage = membershipRole === "owner" || membershipRole === "admin" || membershipRole === "finance";
  const canView = canManage || membershipRole === "viewer";
  const today = isoToday();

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
  const [makeDefaultTerms, setMakeDefaultTerms] = React.useState(false);
  const [termsError, setTermsError] = React.useState<string | null>(null);
  const [termsSaving, setTermsSaving] = React.useState(false);

  const [search, setSearch] = React.useState("");
  const [filter, setFilter] = React.useState<InvoiceFilterKey>("all");
  const [page, setPage] = React.useState(1);

  const [voidInvoiceId, setVoidInvoiceId] = React.useState<string | null>(null);
  const [voidPaymentId, setVoidPaymentId] = React.useState<string | null>(null);
  const [voidReason, setVoidReason] = React.useState("");
  const [voidError, setVoidError] = React.useState<string | null>(null);
  const [voidSaving, setVoidSaving] = React.useState(false);

  const [reminderInvoiceId, setReminderInvoiceId] = React.useState<string | null>(null);
  const [receiptInvoiceId, setReceiptInvoiceId] = React.useState<string | null>(null);
  const [copyDone, setCopyDone] = React.useState(false);

  const [defaultTerms, setDefaultTerms] = React.useState<PaymentTermsKey>("net_30");
  const [defaultCount, setDefaultCount] = React.useState("3");
  const [defaultOpen, setDefaultOpen] = React.useState(false);
  const [defaultSaving, setDefaultSaving] = React.useState(false);

  const opportunityById = React.useMemo(
    () => new Map(opportunities.map((opportunity) => [opportunity.id, opportunity])),
    [opportunities],
  );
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
    const [invoiceResult, paymentResult, installmentResult, settingsResult] = await Promise.all([
      supabase
        .from("invoices")
        .select(
          "id, opportunity_id, invoice_number, description, total_amount, amount_paid, due_date, payment_terms, created_at, status",
        )
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false }),
      supabase
        .from("payments")
        .select(
          "id, organization_id, invoice_id, amount, paid_at, method, reference, note, recorded_by, created_at, voided_at, void_reason",
        )
        .eq("organization_id", organizationId)
        .order("paid_at", { ascending: false }),
      supabase
        .from("invoice_installments")
        .select("id, invoice_id, sequence, due_date, amount")
        .eq("organization_id", organizationId)
        .order("sequence", { ascending: true }),
      supabase
        .from("organizations")
        .select("default_payment_terms, default_installment_count")
        .eq("id", organizationId)
        .maybeSingle(),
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
        voidedAt: row.voided_at ? String(row.voided_at) : undefined,
        voidReason: row.void_reason ? String(row.void_reason) : undefined,
      })),
    );

    const settings = (settingsResult.data ?? null) as Record<string, unknown> | null;
    if (settings) {
      setDefaultTerms(String(settings.default_payment_terms ?? "net_30") as PaymentTermsKey);
      setDefaultCount(String(settings.default_installment_count ?? 3));
    }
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
  const voidInvoice = voidInvoiceId ? invoices.find((invoice) => invoice.id === voidInvoiceId) ?? null : null;
  const reminderInvoice = reminderInvoiceId
    ? invoices.find((invoice) => invoice.id === reminderInvoiceId) ?? null
    : null;
  const receiptInvoice = receiptInvoiceId
    ? invoices.find((invoice) => invoice.id === receiptInvoiceId) ?? null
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
    today,
  );

  const termsPreview = termsInvoice
    ? terms === "installments"
      ? buildInstallmentSchedule(balanceOfInvoice(termsInvoice), Number(installmentCount), firstDue)
      : []
    : [];

  const totals = React.useMemo(
    () =>
      invoices.reduce(
        (sum, invoice) => {
          const balance = balanceOfInvoice(invoice);
          return {
            billed: sum.billed + invoice.totalAmount,
            received: sum.received + invoice.amountPaid,
            outstanding: sum.outstanding + balance,
            overdue: sum.overdue + (isInvoiceOverdue(invoice, today) ? balance : 0),
          };
        },
        { billed: 0, received: 0, outstanding: 0, overdue: 0 },
      ),
    [invoices, today],
  );

  const visible = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    return invoices.filter((invoice) => {
      if (!matchesInvoiceFilter(invoice, filter, today)) return false;
      if (!term) return true;
      const company = companyById.get(invoice.opportunityId) ?? "";
      return (
        company.toLowerCase().includes(term)
        || invoice.invoiceNumber.toLowerCase().includes(term)
        || invoice.description.toLowerCase().includes(term)
      );
    });
  }, [companyById, filter, invoices, search, today]);

  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = visible.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  React.useEffect(() => {
    setPage(1);
  }, [filter, search]);

  const openInvoice = (invoice: InvoiceRow) => {
    setSelectedId(invoice.id);
    setAmount(String(balanceOfInvoice(invoice) || ""));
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
    setMakeDefaultTerms(false);
    setTermsError(null);
  };

  const openVoid = (invoice: InvoiceRow) => {
    const candidates = activePayments(payments, invoice.id);
    setVoidInvoiceId(invoice.id);
    setVoidPaymentId(candidates[0]?.id ?? null);
    setVoidReason("");
    setVoidError(null);
  };

  const openReminder = (invoice: InvoiceRow) => {
    setReminderInvoiceId(invoice.id);
    setCopyDone(false);
  };

  const openDefaultTerms = () => {
    setDefaultCount(defaultCount);
    setDefaultOpen(true);
  };

  const saveDefaultTerms = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!organizationId) return;
    const count = Number(defaultCount);
    if (defaultTerms === "installments" && (!Number.isFinite(count) || count < 1 || count > MAX_INSTALLMENTS)) {
      toast({ title: "Choose between 1 and 24 installments.", variant: "destructive" });
      return;
    }
    setDefaultSaving(true);
    const { error } = await getSupabaseClient().rpc("set_default_payment_terms", {
      p_organization_id: organizationId,
      p_terms: defaultTerms,
      p_count: defaultTerms === "installments" ? Math.trunc(count) : 1,
    });
    setDefaultSaving(false);
    if (error) {
      toast({ title: "The default terms were not saved.", description: error.message, variant: "destructive" });
      return;
    }
    toast({
      title: "Default terms saved.",
      description: `New invoices will start with ${paymentTermsLabel(defaultTerms)}.`,
      variant: "success",
    });
    setDefaultOpen(false);
    await load();
  };

  const saveTerms = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!termsInvoice || !organizationId) return;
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

    if (!error && makeDefaultTerms) {
      const { error: defaultError } = await getSupabaseClient().rpc("set_default_payment_terms", {
        p_organization_id: organizationId,
        p_terms: terms,
        p_count: terms === "installments" ? Math.trunc(count) : 1,
      });
      if (defaultError) {
        setTermsSaving(false);
        setTermsError(defaultError.message);
        return;
      }
      setDefaultTerms(terms);
      setDefaultCount(String(terms === "installments" ? Math.trunc(count) : 1));
    }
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

  const notifyOwnerOfPayment = async (invoiceId: string) => {
    try {
      const { data } = await getSupabaseClient().auth.getSession();
      const token = data.session?.access_token;
      if (!token || !organizationId) return;
      await fetch("/api/finance/notify-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ organizationId, invoiceId }),
      });
    } catch {
      // The payment is saved. A notice that fails to send must not show an error.
    }
  };

  const recordPayment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !organizationId) return;
    const value = Number(amount.replace(/[^0-9.]/g, ""));
    const due = balanceOfInvoice(selected);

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
    void notifyOwnerOfPayment(selected.id);
  };

  const voidPayment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!voidPaymentId) return;
    if (voidReason.trim().length < 3) {
      setVoidError("Give a short reason for the void.");
      return;
    }
    setVoidSaving(true);
    setVoidError(null);
    const { data, error } = await getSupabaseClient().rpc("void_invoice_payment", {
      p_payment_id: voidPaymentId,
      p_reason: voidReason.trim(),
    });
    setVoidSaving(false);
    if (error) {
      setVoidError(error.message);
      return;
    }
    const result = (data ?? {}) as { balance?: number };
    toast({
      title: "Payment voided.",
      description: `The balance due is now ${formatCurrency(Number(result.balance ?? 0), currency)}.`,
      variant: "success",
    });
    setVoidInvoiceId(null);
    window.dispatchEvent(new Event("salesflow:data-changed"));
    await load();
  };

  const printReceipt = () => {
    document.body.classList.add("printing-receipt");
    const cleanup = () => {
      document.body.classList.remove("printing-receipt");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    window.setTimeout(cleanup, 2000);
  };

  const exportInvoices = () => {
    const rows = invoiceCsvRows(
      visible.map((invoice) => ({
        invoiceNumber: invoice.invoiceNumber,
        company: companyById.get(invoice.opportunityId) ?? "Deal",
        description: invoice.description,
        paymentTerms: paymentTermsLabel(invoice.paymentTerms),
        totalAmount: invoice.totalAmount,
        amountPaid: invoice.amountPaid,
        dueDate: invoice.dueDate,
        status: invoice.status,
      })),
      today,
    );
    downloadCsv(`salesflow-invoices-${today}.csv`, buildCsv(rows));
  };

  const exportPayments = () => {
    const invoiceNumberById = new Map(invoices.map((invoice) => [invoice.id, invoice.invoiceNumber]));
    const rows = paymentCsvRows(
      payments.map((payment) => {
        const invoice = invoices.find((entry) => entry.id === payment.invoiceId);
        return {
          paidAt: payment.paidAt,
          invoiceNumber: invoiceNumberById.get(payment.invoiceId) ?? "",
          company: invoice ? companyById.get(invoice.opportunityId) ?? "" : "",
          amount: payment.amount,
          method: methodLabel(payment.method),
          reference: payment.reference,
          note: payment.note,
          voidedAt: payment.voidedAt,
        };
      }),
    );
    downloadCsv(`salesflow-payments-${today}.csv`, buildCsv(rows));
  };

  const reminder = reminderInvoice
    ? buildPaymentReminder({
        company: companyById.get(reminderInvoice.opportunityId) ?? "Customer",
        contact: opportunityById.get(reminderInvoice.opportunityId)?.contact,
        invoiceNumber: reminderInvoice.invoiceNumber,
        totalAmount: reminderInvoice.totalAmount,
        amountPaid: reminderInvoice.amountPaid,
        dueDate: reminderInvoice.dueDate,
        currency,
        today,
      })
    : null;

  const reminderEmail = reminderInvoice
    ? opportunityById.get(reminderInvoice.opportunityId)?.email
    : undefined;
  const mailto = reminder ? reminderMailtoLink(reminderEmail, reminder) : null;

  const copyReminder = async () => {
    if (!reminder) return;
    try {
      await navigator.clipboard.writeText(`${reminder.subject}\n\n${reminder.body}`);
      setCopyDone(true);
      setTimeout(() => setCopyDone(false), 2500);
    } catch {
      toast({ title: "Copy failed. Select the text and copy it yourself.", variant: "destructive" });
    }
  };

  if (!canView) {
    return (
      <EmptyState
        title="Finance access required"
        description="Only finance, a bookkeeper, an admin or the owner can see invoices."
        icon={ShieldCheck}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-[26px] font-bold leading-tight tracking-tight sm:text-[28px]">Invoices</h1>
          <p className="max-w-2xl text-[13px] leading-relaxed text-muted-foreground sm:text-sm">
            Every invoice your team sends. Match a payment to its invoice. The deal moves to
            Closed Won as soon as money is recorded.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={exportInvoices} disabled={visible.length === 0}>
            <Download /> Invoices CSV
          </Button>
          <Button size="sm" variant="outline" onClick={exportPayments} disabled={payments.length === 0}>
            <Download /> Payments CSV
          </Button>
          {canManage ? (
            <Button size="sm" variant="outline" onClick={openDefaultTerms}>
              <CalendarClock /> Default terms
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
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
        <Card className="p-4">
          <p className="flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
            Overdue
          </p>
          <p className="mt-2 text-2xl font-bold tabular text-destructive">
            {formatCurrency(totals.overdue, currency)}
          </p>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-4">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-[15px] font-semibold tracking-tight">All invoices</h2>
            <span className="text-2xs text-muted-foreground">{visible.length}</span>
          </div>
          <div className="relative ml-auto w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search invoices"
              placeholder="Company, number or description"
              className="pl-8"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-border px-5 py-3">
          {INVOICE_FILTERS.map((entry) => (
            <Button
              key={entry.key}
              size="sm"
              variant={filter === entry.key ? "default" : "ghost"}
              onClick={() => setFilter(entry.key)}
            >
              {entry.label}
            </Button>
          ))}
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
        ) : visible.length === 0 ? (
          <EmptyState
            title={invoices.length === 0 ? "No invoices yet" : "No invoices match"}
            description={
              invoices.length === 0
                ? "An invoice appears here after a sales rep creates one for a deal."
                : "Change the search or the filter to see other invoices."
            }
            icon={ReceiptText}
          />
        ) : (
          <ul className="divide-y divide-border">
            {pageRows.map((invoice) => {
              const balance = balanceOfInvoice(invoice);
              const displayStatus = invoiceDisplayStatus(invoice, today);
              const canRecord = canManage
                && invoice.status !== "pending_approval"
                && invoice.status !== "rejected";
              const voidable = canManage && activePayments(payments, invoice.id).length > 0;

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

                  <Badge
                    variant={displayStatus === "overdue" ? "danger" : STATUS_VARIANTS[invoice.status]}
                    className="shrink-0"
                  >
                    {STATUS_LABELS[invoice.status] ?? invoice.status}
                    {displayStatus === "overdue" ? " · Overdue" : ""}
                  </Badge>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!canRecord || balance <= 0}
                    onClick={() => openInvoice(invoice)}
                  >
                    <Banknote />
                    Record payment
                  </Button>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" variant="ghost" aria-label={`More actions for ${invoice.invoiceNumber}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      <DropdownMenuLabel>{invoice.invoiceNumber}</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={!canRecord || balance <= 0}
                        onSelect={() => openTerms(invoice)}
                      >
                        <CalendarClock /> Payment terms
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={!canRecord} onSelect={() => openReminder(invoice)}>
                        <BellRing /> Payment reminder
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setReceiptInvoiceId(invoice.id)}>
                        <Printer /> Receipt
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={!voidable}
                        className="text-destructive focus:text-destructive"
                        onSelect={() => openVoid(invoice)}
                      >
                        <Ban /> Void a payment
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        )}

        {visible.length > PAGE_SIZE ? (
          <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3 text-xs text-muted-foreground">
            <span>
              Page {safePage} of {totalPages}
            </span>
            <div className="flex gap-1">
              <Button
                size="sm"
                variant="ghost"
                aria-label="Previous page"
                disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label="Next page"
                disabled={safePage >= totalPages}
                onClick={() => setPage(safePage + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        ) : null}
      </Card>

      {/* Record payment */}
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
                  {formatCurrency(balanceOfInvoice(selected), currency)} balance due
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
                    <span className="tabular">{formatCurrency(balanceOfInvoice(selected), currency)}</span>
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
                            {payment.paidAt} · {methodLabel(payment.method)}
                            {payment.reference ? ` · ${payment.reference}` : ""}
                            {payment.voidedAt ? " · voided" : ""}
                          </span>
                          <span
                            className={
                              payment.voidedAt
                                ? "shrink-0 font-medium tabular text-muted-foreground line-through"
                                : "shrink-0 font-medium tabular"
                            }
                          >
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

      {/* Payment terms */}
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
                  {termsInvoice.invoiceNumber} · {formatCurrency(balanceOfInvoice(termsInvoice), currency)}{" "}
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

                <label className="flex items-start gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 rounded border-input"
                    checked={makeDefaultTerms}
                    onChange={(event) => setMakeDefaultTerms(event.target.checked)}
                  />
                  Use these terms for new invoices in this workspace.
                </label>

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

      {/* Default terms */}
      <Dialog open={defaultOpen} onOpenChange={setDefaultOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Default payment terms</DialogTitle>
            <DialogDescription>
              New invoices start with these terms. Finance, an admin or the owner can change them.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={saveDefaultTerms}>
            <div className="space-y-1.5">
              <Label htmlFor="default-terms">Terms</Label>
              <select
                id="default-terms"
                className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                value={defaultTerms}
                onChange={(event) => setDefaultTerms(event.target.value as PaymentTermsKey)}
              >
                {PAYMENT_TERM_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            {defaultTerms === "installments" ? (
              <div className="space-y-1.5">
                <Label htmlFor="default-count">Monthly installments</Label>
                <Input
                  id="default-count"
                  type="number"
                  min="1"
                  max={MAX_INSTALLMENTS}
                  value={defaultCount}
                  onChange={(event) => setDefaultCount(event.target.value)}
                />
              </div>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDefaultOpen(false)} disabled={defaultSaving}>
                Cancel
              </Button>
              <Button type="submit" disabled={defaultSaving}>
                {defaultSaving ? "Saving..." : "Save default"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reminder */}
      <Dialog
        open={Boolean(reminderInvoice)}
        onOpenChange={(open) => {
          if (!open) setReminderInvoiceId(null);
        }}
      >
        <DialogContent className="max-w-lg">
          {reminderInvoice && reminder ? (
            <>
              <DialogHeader>
                <DialogTitle>Payment reminder</DialogTitle>
                <DialogDescription>
                  {companyById.get(reminderInvoice.opportunityId) ?? "Customer"} ·{" "}
                  {formatCurrency(balanceOfInvoice(reminderInvoice), currency)} due
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                  <p className="font-semibold">{reminder.subject}</p>
                  <p className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">{reminder.body}</p>
                </div>
                {!reminderEmail ? (
                  <p className="text-2xs text-muted-foreground">
                    This deal has no contact email. Copy the text and send it in your own mailbox or on WhatsApp.
                  </p>
                ) : null}
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setReminderInvoiceId(null)}>
                    Close
                  </Button>
                  {mailto ? (
                    <Button asChild variant="outline">
                      <a href={mailto}>
                        <BellRing /> Open email app
                      </a>
                    </Button>
                  ) : null}
                  <Button type="button" onClick={() => void copyReminder()}>
                    {copyDone ? "Copied" : "Copy message"}
                  </Button>
                </DialogFooter>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Void */}
      <Dialog
        open={Boolean(voidInvoice)}
        onOpenChange={(open) => {
          if (!open) setVoidInvoiceId(null);
        }}
      >
        <DialogContent className="max-w-lg">
          {voidInvoice ? (
            <>
              <DialogHeader>
                <DialogTitle>Void a payment</DialogTitle>
                <DialogDescription>
                  The payment stays in the history with a mark. The invoice and the deal go back to
                  their earlier numbers.
                </DialogDescription>
              </DialogHeader>
              <form className="space-y-3" onSubmit={voidPayment}>
                <div className="space-y-1.5">
                  <Label htmlFor="void-payment">Payment</Label>
                  <select
                    id="void-payment"
                    className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                    value={voidPaymentId ?? ""}
                    onChange={(event) => setVoidPaymentId(event.target.value)}
                  >
                    {activePayments(payments, voidInvoice.id).map((payment) => (
                      <option key={payment.id} value={payment.id}>
                        {payment.paidAt} · {formatCurrency(payment.amount, currency)} · {methodLabel(payment.method)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="void-reason">Reason</Label>
                  <Textarea
                    id="void-reason"
                    rows={2}
                    value={voidReason}
                    onChange={(event) => setVoidReason(event.target.value)}
                    placeholder="For example: the bank returned the transfer"
                    required
                  />
                </div>
                {voidError ? (
                  <p role="alert" className="text-sm text-destructive">
                    {voidError}
                  </p>
                ) : null}
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setVoidInvoiceId(null)} disabled={voidSaving}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="destructive" disabled={voidSaving || !voidPaymentId}>
                    {voidSaving ? "Voiding..." : "Void payment"}
                  </Button>
                </DialogFooter>
              </form>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Receipt */}
      <Dialog
        open={Boolean(receiptInvoice)}
        onOpenChange={(open) => {
          if (!open) setReceiptInvoiceId(null);
        }}
      >
        <DialogContent className="max-w-lg" data-receipt-print>
          {receiptInvoice ? (
            <>
              <DialogHeader>
                <DialogTitle>Payment receipt</DialogTitle>
                <DialogDescription>
                  {companyById.get(receiptInvoice.opportunityId) ?? "Customer"} · {receiptInvoice.invoiceNumber}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Invoice total</span>
                  <span className="tabular">{formatCurrency(receiptInvoice.totalAmount, currency)}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Paid</span>
                  <span className="tabular">{formatCurrency(receiptInvoice.amountPaid, currency)}</span>
                </div>
                <div className="flex justify-between gap-4 border-t border-border pt-2 font-semibold">
                  <span>Balance due</span>
                  <span className="tabular">{formatCurrency(balanceOfInvoice(receiptInvoice), currency)}</span>
                </div>
                <ul className="space-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
                  {activePayments(payments, receiptInvoice.id).map((payment) => (
                    <li key={payment.id} className="flex justify-between gap-4">
                      <span>
                        {payment.paidAt} · {methodLabel(payment.method)}
                        {payment.reference ? ` · ${payment.reference}` : ""}
                      </span>
                      <span className="tabular">{formatCurrency(payment.amount, currency)}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-2xs text-muted-foreground">
                  Status: {invoiceStatusText(invoiceDisplayStatus(receiptInvoice, today))} · issued{" "}
                  {receiptInvoice.issuedAt}
                </p>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setReceiptInvoiceId(null)}>
                  Close
                </Button>
                <Button type="button" onClick={printReceipt}>
                  <Printer /> Print receipt
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
