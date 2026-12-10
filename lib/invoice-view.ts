export type InvoiceViewStatus = "Paid in Full" | "Installment Plan" | "Approved";

export interface InvoiceViewInput {
  amount: number | string | null;
  subtotal?: number | string | null;
  applyVat?: boolean | null;
  vatAmount?: number | string | null;
  totalAmount?: number | string | null;
  amountPaid?: number | string | null;
}

export interface InvoiceViewSummary {
  subtotal: number;
  applyVat: boolean;
  vatAmount: number;
  totalDue: number;
  amountPaid: number;
  balanceRemaining: number;
  status: InvoiceViewStatus;
}

const VAT_RATE = 0.075;

/**
 * One definition of the public invoice amounts, so the page and its tests agree.
 * Stored values win; missing values fall back to the deal amount and 7.5% VAT.
 */
export function summarizeInvoice(input: InvoiceViewInput): InvoiceViewSummary {
  const amount = Number(input.amount) || 0;
  const subtotal = Number(input.subtotal) || amount;
  const applyVat = Boolean(input.applyVat);
  const vatAmount = applyVat
    ? Number(input.vatAmount) || Math.round((subtotal * VAT_RATE + Number.EPSILON) * 100) / 100
    : 0;
  const totalDue = Number(input.totalAmount) || amount;
  const paid = Math.max(Number(input.amountPaid) || 0, 0);
  const balanceRemaining = Math.max(totalDue - paid, 0);

  return {
    subtotal,
    applyVat,
    vatAmount,
    totalDue,
    amountPaid: Math.min(paid, totalDue),
    balanceRemaining,
    status: balanceRemaining === 0 ? "Paid in Full" : paid > 0 ? "Installment Plan" : "Approved",
  };
}
