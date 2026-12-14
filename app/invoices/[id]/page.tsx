import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { PublicInvoiceView, type PublicInvoiceData } from "@/components/invoices/public-invoice-view";
import { summarizeInvoice } from "@/lib/invoice-view";
import { isInvoiceLinkSigningConfigured, verifyInvoiceLinkToken } from "@/lib/server/invoice-links";
import { getAdminClient } from "@/lib/server/supabase-admin";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata: Metadata = {
  title: "Invoice | Lakeside Tech",
  robots: { index: false, follow: false },
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getPaystackPaymentUrl() {
  const configuredUrl = process.env.PAYSTACK_PAYMENT_URL;
  if (!configuredUrl) return null;

  let url: URL;
  try {
    url = new URL(configuredUrl);
  } catch {
    throw new Error("PAYSTACK_PAYMENT_URL must be a valid HTTPS URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("PAYSTACK_PAYMENT_URL must be a valid HTTPS URL.");
  }
  return url.toString();
}

export default async function PublicInvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ t?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!UUID_PATTERN.test(id)) notFound();

  // A raw invoice id must not open the page: customer contact and bank details
  // need the signed token. Without a signing secret the page fails closed in
  // production and stays open in development only.
  const token = typeof query.t === "string" ? query.t : "";
  if (isInvoiceLinkSigningConfigured()) {
    if (!verifyInvoiceLinkToken(id, token)) notFound();
  } else if (process.env.NODE_ENV === "production") {
    notFound();
  }

  const supabase = getAdminClient();
  const { data: invoice, error: invoiceError } = await supabase
    .from("invoices")
    .select("id, organization_id, opportunity_id, invoice_number, description, amount, apply_vat, vat_amount, subtotal, total_amount, due_date, status, created_at, amount_paid, payment_terms")
    .eq("id", id)
    .in("status", ["approved", "sent", "part_paid", "paid"])
    .maybeSingle();

  if (invoiceError) throw new Error(`Could not load invoice: ${invoiceError.message}`);
  if (!invoice) notFound();

  const [organizationResult, opportunityResult, installmentResult] = await Promise.all([
    supabase
      .from("organizations")
      .select("name, currency, bank_name, bank_account_name, bank_account_number, bank_payment_notes")
      .eq("id", invoice.organization_id)
      .maybeSingle(),
    supabase
      .from("opportunities")
      .select("company, contact, email, phone, amount_paid")
      .eq("organization_id", invoice.organization_id)
      .eq("id", invoice.opportunity_id)
      .maybeSingle(),
    supabase
      .from("invoice_installments")
      .select("sequence, due_date, amount")
      .eq("invoice_id", id)
      .order("sequence", { ascending: true }),
  ]);
  if (organizationResult.error) throw new Error(`Could not load invoice organization: ${organizationResult.error.message}`);
  if (opportunityResult.error) throw new Error(`Could not load invoice client: ${opportunityResult.error.message}`);
  if (installmentResult.error) throw new Error(`Could not load invoice installments: ${installmentResult.error.message}`);
  if (!organizationResult.data || !opportunityResult.data) notFound();

  const invoiceAmountPaid = invoice.amount_paid === null || invoice.amount_paid === undefined
    ? null
    : Number(invoice.amount_paid);
  const totals = summarizeInvoice({
    amount: invoice.amount,
    subtotal: invoice.subtotal,
    applyVat: invoice.apply_vat,
    vatAmount: invoice.vat_amount,
    totalAmount: invoice.total_amount,
    amountPaid: invoiceAmountPaid ?? opportunityResult.data.amount_paid,
  });

  const installmentRows = ((installmentResult.data ?? []) as Record<string, unknown>[]).map((row) => ({
    sequence: Number(row.sequence ?? 0),
    dueDate: String(row.due_date ?? ""),
    amount: Number(row.amount ?? 0),
  }));
  const status: PublicInvoiceData["status"] = totals.status;

  const data: PublicInvoiceData = {
    companyName: "Lakeside Tech",
    companyRegistrationNumber: process.env.INVOICE_COMPANY_RC_NUMBER ?? "",
    companyAddress: process.env.INVOICE_COMPANY_ADDRESS ?? "Lagos, Nigeria",
    companyEmail: process.env.INVOICE_COMPANY_EMAIL ?? "",
    companyPhone: process.env.INVOICE_COMPANY_PHONE ?? "",
    invoiceNumber: invoice.invoice_number,
    issueDate: invoice.created_at,
    dueDate: invoice.due_date,
    status,
    description: invoice.description,
    quantity: 1,
    unitRate: totals.subtotal,
    subtotal: totals.subtotal,
    applyVat: totals.applyVat,
    vatAmount: totals.vatAmount,
    totalDue: totals.totalDue,
    amountPaid: totals.amountPaid,
    balanceRemaining: totals.balanceRemaining,
    installments: installmentRows,
    currency: organizationResult.data.currency === "NGN" ? "NGN" : "USD",
    client: {
      company: opportunityResult.data.company ?? "",
      contact: opportunityResult.data.contact ?? "",
      email: opportunityResult.data.email ?? "",
      phone: opportunityResult.data.phone ?? "",
    },
    settlement: {
      bankName: organizationResult.data.bank_name ?? "",
      accountName: organizationResult.data.bank_account_name ?? "",
      accountNumber: organizationResult.data.bank_account_number ?? "",
      paymentInstructions: organizationResult.data.bank_payment_notes ?? "",
    },
    paystackPaymentUrl: getPaystackPaymentUrl(),
  };

  return <PublicInvoiceView invoice={data} />;
}
