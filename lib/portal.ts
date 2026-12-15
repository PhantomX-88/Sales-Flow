import type {
  PaymentInstallmentStatus,
  PortalPaymentInstructions,
  PublicPaymentPortalData,
} from "@/lib/types";

type JsonRecord = Record<string, unknown>;

const INSTALLMENT_STATUSES: PaymentInstallmentStatus[] = [
  "scheduled",
  "due_soon",
  "overdue",
  "partial",
  "paid",
  "waived",
];
const INVOICE_STATUSES = ["approved", "sent", "part_paid", "paid"] as const;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function finiteNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function optionalTimestamp(value: unknown): string | undefined | null {
  if (value === null || value === undefined) return undefined;
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}

function parseInstructions(value: unknown): PortalPaymentInstructions | null {
  if (!isRecord(value)) return null;
  const allowedFields = [
    "bank_name",
    "account_name",
    "account_number",
    "notes",
    "payment_url",
    "mobile_money",
  ] as const;
  const instructions: PortalPaymentInstructions = {};
  for (const field of allowedFields) {
    const entry = value[field];
    if (entry === undefined || entry === null) continue;
    if (typeof entry !== "string") return null;
    instructions[field] = entry;
  }
  return instructions;
}

export function parsePublicPaymentPortal(value: unknown): PublicPaymentPortalData | null {
  if (!isRecord(value)) return null;
  const organization = value.organization;
  const invoice = value.invoice;
  const opportunity = value.opportunity;
  const installments = value.installments;

  if (!isRecord(organization) || !isRecord(invoice) || !isRecord(opportunity) || !Array.isArray(installments)) {
    return null;
  }

  const paymentInstructions = parseInstructions(organization.payment_instructions);
  if (
    !nonEmptyString(organization.name)
    || !nonEmptyString(organization.currency)
    || !paymentInstructions
    || typeof organization.white_label_portal !== "boolean"
    || !nonEmptyString(invoice.id)
    || !nonEmptyString(invoice.invoice_number)
    || typeof invoice.description !== "string"
    || !finiteNonNegativeNumber(invoice.total_amount)
    || !finiteNonNegativeNumber(invoice.amount_paid)
    || !finiteNonNegativeNumber(invoice.balance)
    || !nonEmptyString(invoice.due_date)
    || !ISO_DATE.test(invoice.due_date)
    || !INVOICE_STATUSES.includes(invoice.status as (typeof INVOICE_STATUSES)[number])
    || !nonEmptyString(opportunity.company)
  ) {
    return null;
  }

  const parsedInstallments = [];
  for (const value of installments) {
    if (!isRecord(value)) return null;
    const paidAt = optionalTimestamp(value.paid_at);
    const clientMarkedPaidAt = optionalTimestamp(value.client_marked_paid_at);
    if (
      !nonEmptyString(value.id)
      || typeof value.installment_number !== "number"
      || !Number.isInteger(value.installment_number)
      || value.installment_number < 1
      || !nonEmptyString(value.label)
      || !finiteNonNegativeNumber(value.amount_due)
      || !finiteNonNegativeNumber(value.amount_paid)
      || !finiteNonNegativeNumber(value.balance)
      || !nonEmptyString(value.due_date)
      || !ISO_DATE.test(value.due_date)
      || !INSTALLMENT_STATUSES.includes(value.status as PaymentInstallmentStatus)
      || paidAt === null
      || clientMarkedPaidAt === null
    ) {
      return null;
    }

    parsedInstallments.push({
      id: value.id,
      installmentNumber: value.installment_number,
      label: value.label,
      amountDue: value.amount_due,
      amountPaid: value.amount_paid,
      balance: value.balance,
      dueDate: value.due_date,
      status: value.status as PaymentInstallmentStatus,
      paidAt,
      clientMarkedPaidAt,
    });
  }

  return {
    organization: {
      name: organization.name,
      currency: organization.currency,
      paymentInstructions,
      whiteLabelPortal: organization.white_label_portal,
    },
    invoice: {
      id: invoice.id,
      invoiceNumber: invoice.invoice_number,
      description: invoice.description,
      totalAmount: invoice.total_amount,
      amountPaid: invoice.amount_paid,
      balance: invoice.balance,
      dueDate: invoice.due_date,
      status: invoice.status as PublicPaymentPortalData["invoice"]["status"],
    },
    opportunity: { company: opportunity.company },
    installments: parsedInstallments,
  };
}
