/**
 * Payment terms and installment plans for an invoice.
 * Pure functions so the database function and the UI agree on the numbers.
 */

export type PaymentTermsKey =
  | "due_on_receipt"
  | "net_15"
  | "net_30"
  | "net_60"
  | "installments";

export interface PaymentTermOption {
  value: PaymentTermsKey;
  label: string;
  /** Days added to the issue date. `null` means a custom installment plan. */
  days: number | null;
}

export const PAYMENT_TERM_OPTIONS: PaymentTermOption[] = [
  { value: "due_on_receipt", label: "Due on receipt", days: 0 },
  { value: "net_15", label: "Net 15", days: 15 },
  { value: "net_30", label: "Net 30", days: 30 },
  { value: "net_60", label: "Net 60", days: 60 },
  { value: "installments", label: "Installment plan", days: null },
];

export const MAX_INSTALLMENTS = 24;

export function paymentTermsLabel(terms: string): string {
  return PAYMENT_TERM_OPTIONS.find((option) => option.value === terms)?.label ?? terms;
}

function toUtcDate(isoDate: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const date = new Date(`${isoDate}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function format(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Add whole days to an ISO date (YYYY-MM-DD). */
export function addDays(isoDate: string, days: number): string {
  const date = toUtcDate(isoDate);
  if (!date) return isoDate;
  date.setUTCDate(date.getUTCDate() + days);
  return format(date);
}

/** Add whole months to an ISO date, keeping the day of month where possible. */
export function addMonths(isoDate: string, months: number): string {
  const date = toUtcDate(isoDate);
  if (!date) return isoDate;
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return format(date);
}

/** The due date a term gives an invoice issued on `issuedAt`. */
export function dueDateForTerms(terms: PaymentTermsKey, issuedAt: string): string {
  const option = PAYMENT_TERM_OPTIONS.find((entry) => entry.value === terms);
  if (!option || option.days === null) return issuedAt;
  return addDays(issuedAt, option.days);
}

export interface InstallmentPlanRow {
  sequence: number;
  dueDate: string;
  amount: number;
}

/**
 * Split a balance into equal monthly installments. The last row takes the
 * rounding remainder so the rows always add up to the exact balance.
 */
export function buildInstallmentSchedule(
  balance: number,
  count: number,
  firstDue: string,
): InstallmentPlanRow[] {
  if (!Number.isFinite(balance) || balance <= 0) return [];
  const totalCents = Math.round(balance * 100);
  if (totalCents <= 0) return [];
  const requested = Math.trunc(Number.isFinite(count) ? count : 1);
  const parts = Math.min(Math.max(requested, 1), MAX_INSTALLMENTS, totalCents);
  const baseCents = Math.floor(totalCents / parts);

  return Array.from({ length: parts }, (_, index) => ({
    sequence: index + 1,
    dueDate: addMonths(firstDue, index),
    amount: (index === parts - 1 ? totalCents - baseCents * (parts - 1) : baseCents) / 100,
  }));
}

export type InstallmentState = "paid" | "overdue" | "due" | "upcoming";

/** Mark each planned row as paid, overdue, due today or still to come. */
export function installmentStates(
  schedule: InstallmentPlanRow[],
  amountPaid: number,
  today: string,
): InstallmentState[] {
  let covered = Number.isFinite(amountPaid) ? Math.max(amountPaid, 0) : 0;

  return schedule.map((row) => {
    if (covered >= row.amount - 0.005) {
      covered -= row.amount;
      return "paid";
    }
    return row.dueDate < today ? "overdue" : row.dueDate === today ? "due" : "upcoming";
  });
}
