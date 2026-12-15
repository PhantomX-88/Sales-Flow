import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { PaymentConfirmationForm } from "@/components/invoices/payment-confirmation-form";
import { parsePublicPaymentPortal } from "@/lib/portal";
import { getAdminClient } from "@/lib/server/supabase-admin";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata: Metadata = {
  title: "Payment status | SalesFlow",
  robots: { index: false, follow: false },
};

function formatCurrency(value: number, currency: string): string {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

function installmentLabel(status: string): string {
  if (status === "paid") return "Paid";
  if (status === "partial") return "Partially paid";
  if (status === "overdue") return "Overdue";
  if (status === "due_soon") return "Due next";
  if (status === "waived") return "Waived";
  return "Upcoming";
}

function paymentUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export default async function PaymentPortalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) notFound();

  const admin = getAdminClient();
  const { data, error } = await admin.rpc("get_public_payment_portal", { p_token: token });
  if (error) throw new Error(`Could not load the payment portal: ${error.message}`);
  const portal = parsePublicPaymentPortal(data);
  if (!portal) notFound();

  const instructions = portal.organization.paymentInstructions;
  const transferUrl = paymentUrl(instructions.payment_url);
  const initials = portal.organization.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-8 text-slate-900 sm:px-6">
      <article className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <header className="flex items-center gap-3 border-b border-slate-200 pb-5">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-lg font-bold text-white" aria-hidden="true">
            {initials || "SF"}
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Payment status</p>
            <h1 className="truncate text-xl font-bold">{portal.organization.name}</h1>
          </div>
        </header>

        <section className="mt-6 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Invoice</p>
            <p className="mt-1 text-lg font-bold">{portal.invoice.invoiceNumber}</p>
            <p className="mt-1 text-sm text-slate-600">{portal.opportunity.company} · {portal.invoice.description}</p>
          </div>
          <dl className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:col-span-2">
            <div>
              <dt className="text-slate-500">Approved total</dt>
              <dd className="mt-1 font-semibold tabular-nums">
                {formatCurrency(portal.invoice.totalAmount, portal.organization.currency)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Paid</dt>
              <dd className="mt-1 font-semibold tabular-nums">
                {formatCurrency(portal.invoice.amountPaid, portal.organization.currency)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Remaining balance</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums">
                {formatCurrency(portal.invoice.balance, portal.organization.currency)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Invoice due</dt>
              <dd className="mt-1 font-semibold">{formatDate(portal.invoice.dueDate)}</dd>
            </div>
          </dl>
        </section>

        <section className="mt-7" aria-labelledby="installment-heading">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="installment-heading" className="text-base font-semibold">Payment schedule</h2>
              <p className="mt-1 text-sm text-slate-500">Track each scheduled amount and its verification status.</p>
            </div>
          </div>
          {portal.installments.length ? (
            <ol className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200">
              {portal.installments.map((installment) => (
                <li key={installment.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                  <div className="min-w-0">
                    <p className="font-semibold">{installment.label}</p>
                    <p className="mt-0.5 text-sm text-slate-500">
                      Due {formatDate(installment.dueDate)}
                      {installment.clientMarkedPaidAt && installment.status !== "paid"
                        ? " · Confirmation received"
                        : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold tabular-nums">
                      {formatCurrency(installment.amountDue, portal.organization.currency)}
                    </p>
                    <p className={`mt-0.5 text-xs font-medium ${
                      installment.status === "paid"
                        ? "text-emerald-700"
                        : installment.status === "overdue"
                          ? "text-red-700"
                          : installment.status === "due_soon"
                            ? "text-amber-700"
                            : "text-slate-500"
                    }`}>
                      {installmentLabel(installment.status)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-4 rounded-xl border border-dashed border-slate-300 px-4 py-6 text-sm text-slate-600">
              No installment schedule has been published for this invoice.
            </p>
          )}
        </section>

        <section className="mt-7 rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-semibold">Payment instructions</h2>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            {instructions.bank_name ? <div><dt className="text-slate-500">Bank</dt><dd className="mt-0.5 font-medium">{instructions.bank_name}</dd></div> : null}
            {instructions.account_name ? <div><dt className="text-slate-500">Account name</dt><dd className="mt-0.5 font-medium">{instructions.account_name}</dd></div> : null}
            {instructions.account_number ? <div><dt className="text-slate-500">Account number</dt><dd className="mt-0.5 font-medium tabular-nums">{instructions.account_number}</dd></div> : null}
            {instructions.mobile_money ? <div><dt className="text-slate-500">Mobile money</dt><dd className="mt-0.5 font-medium">{instructions.mobile_money}</dd></div> : null}
          </dl>
          {instructions.notes ? <p className="mt-3 whitespace-pre-wrap text-sm text-slate-600">{instructions.notes}</p> : null}
          {transferUrl ? (
            <a href={transferUrl} target="_blank" rel="noreferrer" className="portal-print-hide mt-4 inline-flex text-sm font-semibold text-blue-700 underline">
              Open payment page
            </a>
          ) : null}
        </section>

        <PaymentConfirmationForm token={token} installments={portal.installments} />

        {!portal.organization.whiteLabelPortal ? (
          <footer className="mt-8 border-t border-slate-200 pt-4 text-center text-xs text-slate-500">
            Tracked with SalesFlow — Deal-to-Cash for sales teams
          </footer>
        ) : null}
      </article>
    </main>
  );
}
