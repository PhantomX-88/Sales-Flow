"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import type { PublicPortalInstallment } from "@/lib/types";

interface PaymentConfirmationFormProps {
  token: string;
  installments: PublicPortalInstallment[];
}

export function PaymentConfirmationForm({ token, installments }: PaymentConfirmationFormProps) {
  const router = useRouter();
  const availableInstallments = installments.filter(
    (installment) => installment.status !== "paid" && installment.status !== "waived",
  );
  const [installmentId, setInstallmentId] = React.useState(availableInstallments[0]?.id ?? "");
  const [reference, setReference] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [isError, setIsError] = React.useState(false);

  if (availableInstallments.length === 0) return null;

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setMessage("");
    setIsError(false);
    try {
      const response = await fetch("/api/portal/confirm-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, installmentId, reference: reference.trim() }),
      });
      const result = await response.json() as { error?: string; ok?: boolean };
      if (!response.ok || !result.ok) {
        setIsError(true);
        setMessage(result.error ?? "Your payment confirmation could not be saved.");
        return;
      }
      setReference("");
      setMessage("Thanks. The organization has been asked to verify your transfer.");
      router.refresh();
    } catch {
      setIsError(true);
      setMessage("Your payment confirmation could not be saved. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="portal-print-hide mt-6 rounded-xl border border-slate-200 bg-slate-50 p-5">
      <h2 className="text-base font-semibold text-slate-900">I&apos;ve sent this payment</h2>
      <p className="mt-1 text-sm text-slate-600">
        Share the transfer reference so the organization can verify and reconcile it.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium text-slate-700">
          Installment
          <select
            required
            value={installmentId}
            onChange={(event) => setInstallmentId(event.target.value)}
            className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm"
          >
            {availableInstallments.map((installment) => (
              <option key={installment.id} value={installment.id}>
                {installment.label} · {installment.dueDate}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-medium text-slate-700">
          Transfer reference
          <input
            required
            maxLength={240}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm"
            placeholder="Bank transfer reference"
          />
        </label>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || !installmentId || !reference.trim()}
          className="inline-flex h-10 items-center justify-center rounded-md bg-slate-900 px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Submitting…" : "Submit for verification"}
        </button>
        {message ? (
          <p role={isError ? "alert" : "status"} className={`text-sm ${isError ? "text-red-700" : "text-emerald-700"}`}>
            {message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
