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
  label?: string;
}

export type InstallmentCadence = "weekly" | "biweekly" | "monthly" | "quarterly" | "custom";

export interface CustomInstallmentDraft {
  amount: number;
  dueDate: string;
  label?: string;
}

function isValidIsoDate(value: string): boolean {
  const date = toUtcDate(value);
  return Boolean(date && date.toISOString().slice(0, 10) === value);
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

/**
 * Build a schedule in integer cents so the final installment absorbs rounding.
 * Custom milestones are accepted only when their explicit amounts equal the
 * invoice balance; they are never silently normalized.
 */
export function buildCadenceSchedule(
  balance: number,
  count: number,
  firstDue: string,
  cadence: InstallmentCadence,
  customMilestones: readonly CustomInstallmentDraft[] = [],
): InstallmentPlanRow[] {
  if (!Number.isFinite(balance) || balance <= 0) {
    throw new Error("Enter an invoice balance above zero.");
  }
  if (!isValidIsoDate(firstDue)) {
    throw new Error("Enter a valid first due date.");
  }

  const totalCents = Math.round(balance * 100);
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
    throw new Error("The invoice balance must be at least one cent.");
  }

  if (cadence === "custom") {
    if (customMilestones.length === 0 || customMilestones.length > MAX_INSTALLMENTS) {
      throw new Error(`Enter between 1 and ${MAX_INSTALLMENTS} custom milestones.`);
    }

    const milestones = customMilestones.map((milestone, index) => {
      const cents = Math.round(milestone.amount * 100);
      if (!Number.isSafeInteger(cents) || cents <= 0) {
        throw new Error(`Milestone ${index + 1} must be at least one cent.`);
      }
      if (!isValidIsoDate(milestone.dueDate)) {
        throw new Error(`Milestone ${index + 1} needs a valid due date.`);
      }
      return {
        sequence: index + 1,
        dueDate: milestone.dueDate,
        amount: cents / 100,
        label: milestone.label?.trim().slice(0, 120) || `Milestone ${index + 1}`,
      };
    });

    const scheduledCents = milestones.reduce((sum, milestone) => sum + Math.round(milestone.amount * 100), 0);
    if (scheduledCents !== totalCents) {
      throw new Error("Custom milestone amounts must equal the invoice balance.");
    }
    return milestones;
  }

  if (!["weekly", "biweekly", "monthly", "quarterly"].includes(cadence)) {
    throw new Error("Choose a valid installment cadence.");
  }

  const requested = Math.trunc(Number.isFinite(count) ? count : 1);
  const parts = Math.min(Math.max(requested, 1), MAX_INSTALLMENTS, totalCents);
  const baseCents = Math.floor(totalCents / parts);
  const intervalDays = cadence === "weekly" ? 7 : cadence === "biweekly" ? 14 : null;
  const monthStep = cadence === "quarterly" ? 3 : 1;

  return Array.from({ length: parts }, (_, index) => {
    const dueDate = intervalDays === null
      ? addMonths(firstDue, index * monthStep)
      : addDays(firstDue, index * intervalDays);
    return {
      sequence: index + 1,
      dueDate,
      amount: (index === parts - 1 ? totalCents - baseCents * (parts - 1) : baseCents) / 100,
      label: `Installment ${index + 1} of ${parts}`,
    };
  });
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
