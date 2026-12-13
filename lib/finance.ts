/**
 * Pure finance helpers shared by the invoice screen, the reports screen and
 * the tests. No React and no Supabase here, so the numbers are easy to check.
 */

import type { InvoiceStatus, PipelineStage } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";

export interface InvoiceAmounts {
  totalAmount: number;
  amountPaid: number;
  dueDate: string;
  status: InvoiceStatus;
}

/** Money still owed on an invoice (never below zero). */
export function balanceOf(invoice: Pick<InvoiceAmounts, "totalAmount" | "amountPaid">): number {
  const total = Number.isFinite(invoice.totalAmount) ? invoice.totalAmount : 0;
  const paid = Number.isFinite(invoice.amountPaid) ? invoice.amountPaid : 0;
  return Math.max(total - paid, 0);
}

export type InvoiceDisplayStatus = InvoiceStatus | "overdue";

const NOTHING_DUE: InvoiceStatus[] = ["paid", "pending_approval", "rejected"];

/** Past its due date and still open. Approvals and rejects are never overdue. */
export function isInvoiceOverdue(invoice: InvoiceAmounts, today: string): boolean {
  if (NOTHING_DUE.includes(invoice.status)) return false;
  if (!invoice.dueDate) return false;
  return invoice.dueDate < today && balanceOf(invoice) > 0;
}

/** The badge the invoice list shows: `overdue` wins over the stored status. */
export function invoiceDisplayStatus(invoice: InvoiceAmounts, today: string): InvoiceDisplayStatus {
  return isInvoiceOverdue(invoice, today) ? "overdue" : invoice.status;
}

/** Whole days late. Zero or less means the invoice is not late. */
export function daysLate(dueDate: string, today: string): number {
  if (!dueDate) return 0;
  const due = Date.parse(`${dueDate}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(due) || Number.isNaN(now)) return 0;
  return Math.round((now - due) / 86_400_000);
}

export type InvoiceFilterKey = "all" | "overdue" | "open" | "part_paid" | "paid" | "pending_approval";

export const INVOICE_FILTERS: { key: InvoiceFilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "overdue", label: "Overdue" },
  { key: "open", label: "Unpaid" },
  { key: "part_paid", label: "Part paid" },
  { key: "paid", label: "Paid" },
  { key: "pending_approval", label: "Awaiting approval" },
];

export function matchesInvoiceFilter(
  invoice: InvoiceAmounts,
  filter: InvoiceFilterKey,
  today: string,
): boolean {
  switch (filter) {
    case "overdue":
      return isInvoiceOverdue(invoice, today);
    case "open":
      return balanceOf(invoice) > 0;
    case "part_paid":
      return invoice.status === "part_paid";
    case "paid":
      return invoice.status === "paid";
    case "pending_approval":
      return invoice.status === "pending_approval";
    case "all":
    default:
      return true;
  }
}

export interface ReminderInput {
  company: string;
  contact?: string;
  invoiceNumber: string;
  totalAmount: number;
  amountPaid: number;
  dueDate: string;
  currency: "NGN" | "USD";
  today: string;
}

export interface PaymentReminder {
  subject: string;
  body: string;
}

/** A short, polite reminder the finance team can copy or send from its own mailbox. */
export function buildPaymentReminder(input: ReminderInput): PaymentReminder {
  const balance = balanceOf(input);
  const late = daysLate(input.dueDate, input.today);
  const dueLine = late > 0
    ? `It was due on ${input.dueDate}, ${late} ${late === 1 ? "day" : "days"} ago.`
    : `It is due on ${input.dueDate}.`;
  const paidLine = input.amountPaid > 0
    ? `We have received ${formatCurrency(input.amountPaid, input.currency)} so far. `
    : "";

  return {
    subject: `Payment reminder: invoice ${input.invoiceNumber}`,
    body: [
      `Hello ${input.contact?.trim() || input.company},`,
      "",
      `Our records show invoice ${input.invoiceNumber} for ${formatCurrency(input.totalAmount, input.currency)} is still open. ${paidLine}The balance due is ${formatCurrency(balance, input.currency)}.`,
      dueLine,
      "",
      "Please send the payment or tell us the expected date.",
      "",
      "Thank you.",
    ].join("\n"),
  };
}

/** A `mailto:` link for the reminder, or null when there is no address. */
export function reminderMailtoLink(email: string | undefined, reminder: PaymentReminder): string | null {
  const address = email?.trim();
  if (!address || !address.includes("@")) return null;
  return `mailto:${address}?subject=${encodeURIComponent(reminder.subject)}&body=${encodeURIComponent(reminder.body)}`;
}

export interface InvoiceCsvInput extends InvoiceAmounts {
  invoiceNumber: string;
  description: string;
  company: string;
  paymentTerms: string;
}

const STATUS_TEXT: Record<InvoiceDisplayStatus, string> = {
  pending_approval: "Awaiting approval",
  approved: "Approved",
  sent: "Sent",
  part_paid: "Part paid",
  paid: "Paid",
  rejected: "Rejected",
  overdue: "Overdue",
};

export function invoiceStatusText(status: InvoiceDisplayStatus): string {
  return STATUS_TEXT[status] ?? status;
}

/** Rows for the invoice CSV export, with a header row first. */
export function invoiceCsvRows(invoices: InvoiceCsvInput[], today: string): (string | number)[][] {
  const header = [
    "Invoice",
    "Company",
    "Description",
    "Terms",
    "Issued",
    "Due",
    "Total",
    "Paid",
    "Balance",
    "Status",
  ];
  const rows = invoices.map((invoice) => [
    invoice.invoiceNumber,
    invoice.company,
    invoice.description,
    invoice.paymentTerms,
    "",
    invoice.dueDate,
    invoice.totalAmount,
    invoice.amountPaid,
    balanceOf(invoice),
    invoiceStatusText(invoiceDisplayStatus(invoice, today)),
  ]);
  return [header, ...rows];
}

export interface PaymentCsvInput {
  paidAt: string;
  invoiceNumber: string;
  company: string;
  amount: number;
  method: string;
  reference?: string;
  note?: string;
  voidedAt?: string;
}

export function paymentCsvRows(payments: PaymentCsvInput[]): (string | number)[][] {
  const header = ["Paid on", "Invoice", "Company", "Amount", "Method", "Reference", "Note", "Voided"];
  const rows = payments.map((payment) => [
    payment.paidAt,
    payment.invoiceNumber,
    payment.company,
    payment.amount,
    payment.method,
    payment.reference ?? "",
    payment.note ?? "",
    payment.voidedAt ? "Yes" : "No",
  ]);
  return [header, ...rows];
}

/* ------------------------------------------------------------------ */
/* Win / loss and churn reasons                                        */
/* ------------------------------------------------------------------ */

export interface WinLossRow {
  owner: string;
  wonCount: number;
  lostCount: number;
  openCount: number;
  wonValue: number;
  lostValue: number;
  /** Won ÷ (won + lost), as a percentage. Zero when nothing is closed. */
  winRate: number;
}

export interface WinLossDeal {
  owner: string;
  stage: PipelineStage;
  value: number;
}

/** Win/loss totals per owner. Only closed deals count toward the win rate. */
export function summarizeWinLoss(deals: WinLossDeal[]): WinLossRow[] {
  const map = new Map<string, WinLossRow>();

  for (const deal of deals) {
    const owner = deal.owner || "Unassigned";
    const row =
      map.get(owner) ??
      { owner, wonCount: 0, lostCount: 0, openCount: 0, wonValue: 0, lostValue: 0, winRate: 0 };

    if (deal.stage === "Closed Won") {
      row.wonCount += 1;
      row.wonValue += deal.value;
    } else if (deal.stage === "Closed Lost") {
      row.lostCount += 1;
      row.lostValue += deal.value;
    } else {
      row.openCount += 1;
    }
    map.set(owner, row);
  }

  const rows = [...map.values()].map((row) => {
    const closed = row.wonCount + row.lostCount;
    return { ...row, winRate: closed === 0 ? 0 : (row.wonCount / closed) * 100 };
  });

  return rows.sort((a, b) => b.wonValue - a.wonValue || a.owner.localeCompare(b.owner));
}

export interface ChurnReasonRow {
  reason: string;
  count: number;
  outstanding: number;
}

/** Count churn records by reason. Case and extra spaces are ignored. */
export function churnReasonCounts(
  records: { reason: string; outstandingAmount: number }[],
): ChurnReasonRow[] {
  const map = new Map<string, ChurnReasonRow>();

  for (const record of records) {
    const reason = record.reason.trim().replace(/\s+/g, " ") || "Not stated";
    const key = reason.toLowerCase();
    const row = map.get(key) ?? { reason, count: 0, outstanding: 0 };
    row.count += 1;
    row.outstanding += Number.isFinite(record.outstandingAmount) ? record.outstandingAmount : 0;
    map.set(key, row);
  }

  return [...map.values()].sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}
