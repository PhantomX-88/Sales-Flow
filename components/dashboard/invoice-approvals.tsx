"use client";

import * as React from "react";
import { CheckCircle2, FileText, XCircle } from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { usePipeline } from "@/components/dashboard/pipeline-provider";
import { Badge } from "@/components/ui/badge";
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
import { Textarea } from "@/components/ui/textarea";
import { getSupabaseClient } from "@/lib/supabase";
import { formatCurrency } from "@/lib/utils";

type PendingInvoice = { id: string; opportunity_id: string; invoice_number: string; description: string; amount: number; due_date: string; company: string; created_at: string };

export function InvoiceApprovals() {
  const { organizationId, userId } = useAuth();
  const { opportunities, currency } = usePipeline();
  const [invoices, setInvoices] = React.useState<PendingInvoice[]>([]);
  const [busy, setBusy] = React.useState("");
  const [error, setError] = React.useState("");
  const [refresh, setRefresh] = React.useState(0);
  const [reviewTarget, setReviewTarget] = React.useState<{
    invoiceId: string;
    status: "approved" | "rejected";
    invoiceNumber: string;
  } | null>(null);
  const [reason, setReason] = React.useState("");

  React.useEffect(() => {
    if (!organizationId) return;
    let active = true;
    void (async () => {
      const { data, error: queryError } = await getSupabaseClient().from("invoices").select("*").eq("organization_id", organizationId).eq("status", "pending_approval").order("created_at", { ascending: true });
      if (!active) return;
      if (queryError) { setError(queryError.message); return; }
      const names = new Map(opportunities.map((opportunity) => [opportunity.id, opportunity.company]));
      setInvoices((data ?? []).map((row) => ({
        id: String(row.id),
        opportunity_id: String(row.opportunity_id),
        invoice_number: String(row.invoice_number),
        description: String(row.description),
        amount: Number(row.amount),
        due_date: String(row.due_date),
        company: names.get(String(row.opportunity_id)) ?? "Opportunity",
        created_at: String(row.created_at),
      })));
    })();
    return () => { active = false; };
  }, [opportunities, organizationId, refresh]);

  const review = async () => {
    if (!organizationId || !userId || !reviewTarget || reason.trim().length < 3) return;
    setBusy(reviewTarget.invoiceId);
    const { error: saveError } = await getSupabaseClient().rpc("review_invoice", {
      p_invoice_id: reviewTarget.invoiceId,
      p_decision: reviewTarget.status,
      p_reason: reason.trim(),
    });
    setBusy("");
    if (saveError) { setError(saveError.message); return; }
    setReviewTarget(null);
    setReason("");
    setRefresh((current) => current + 1);
  };

  return (
    <>
      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border px-5 py-4">
          <FileText className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-[15px] font-semibold">Invoice approvals</h2>
          <Badge variant="secondary">{invoices.length}</Badge>
        </div>
        {error ? <p role="alert" className="px-5 py-3 text-sm text-destructive">{error}</p> : null}
        {invoices.length === 0 ? (
          <p className="px-5 py-8 text-sm text-muted-foreground">No invoices are waiting for approval.</p>
        ) : (
          <ul className="divide-y divide-border">
            {invoices.map((invoice) => (
              <li key={invoice.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{invoice.company} · {invoice.invoice_number}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {invoice.description} · {formatCurrency(invoice.amount, currency)} · due {invoice.due_date}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setReviewTarget({ invoiceId: invoice.id, status: "rejected", invoiceNumber: invoice.invoice_number })}
                >
                  <XCircle /> Reject
                </Button>
                <Button
                  size="sm"
                  onClick={() => setReviewTarget({ invoiceId: invoice.id, status: "approved", invoiceNumber: invoice.invoice_number })}
                >
                  <CheckCircle2 /> Approve
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Dialog
        open={Boolean(reviewTarget)}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setReviewTarget(null);
            setReason("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{reviewTarget?.status === "approved" ? "Approve invoice" : "Reject invoice"}</DialogTitle>
            <DialogDescription>
              Add a reason for {reviewTarget?.invoiceNumber}. This is recorded in the audit history.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            placeholder={reviewTarget?.status === "approved" ? "Approval reason" : "Reason for rejection"}
            aria-label="Approval or rejection reason"
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setReviewTarget(null);
                setReason("");
              }}
              disabled={Boolean(busy)}
            >
              Cancel
            </Button>
            <Button onClick={() => void review()} disabled={Boolean(busy) || reason.trim().length < 3}>
              {busy ? "Saving…" : reviewTarget?.status === "approved" ? "Approve invoice" : "Reject invoice"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
