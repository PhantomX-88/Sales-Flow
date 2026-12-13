"use client";

import * as React from "react";
import { BarChart3, TrendingDown, Trophy } from "lucide-react";

import { EmptyState } from "@/components/dashboard/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { useAuth } from "@/components/auth/auth-provider";
import { usePipeline } from "@/components/dashboard/pipeline-provider";
import { Card } from "@/components/ui/card";
import { churnReasonCounts, summarizeWinLoss } from "@/lib/finance";
import { getSupabaseClient } from "@/lib/supabase";
import { formatCurrency, formatPercent } from "@/lib/utils";

interface ChurnRow {
  reason: string;
  outstanding_amount: number;
}

export function ReportsView() {
  const { organizationId } = useAuth();
  const { opportunities, currency } = usePipeline();
  const [churn, setChurn] = React.useState<ChurnRow[]>([]);
  const [churnError, setChurnError] = React.useState("");

  React.useEffect(() => {
    if (!organizationId) return;
    let active = true;
    void (async () => {
      const { data, error } = await getSupabaseClient()
        .from("churn_records")
        .select("reason, outstanding_amount")
        .eq("organization_id", organizationId);
      if (!active) return;
      if (error) {
        setChurnError(error.message);
        return;
      }
      setChurnError("");
      setChurn((data ?? []) as ChurnRow[]);
    })();
    return () => {
      active = false;
    };
  }, [organizationId]);

  const winLoss = React.useMemo(
    () =>
      summarizeWinLoss(
        opportunities
          .filter((opportunity) => !opportunity.deletedAt)
          .map((opportunity) => ({
            owner: opportunity.owner || "Unassigned",
            stage: opportunity.stage,
            value: opportunity.value,
          })),
      ),
    [opportunities],
  );

  const totals = React.useMemo(
    () =>
      winLoss.reduce(
        (sum, row) => ({
          won: sum.won + row.wonCount,
          lost: sum.lost + row.lostCount,
          wonValue: sum.wonValue + row.wonValue,
          lostValue: sum.lostValue + row.lostValue,
        }),
        { won: 0, lost: 0, wonValue: 0, lostValue: 0 },
      ),
    [winLoss],
  );

  const overallRate = totals.won + totals.lost === 0 ? 0 : (totals.won / (totals.won + totals.lost)) * 100;

  const reasons = React.useMemo(
    () =>
      churnReasonCounts(
        churn.map((row) => ({
          reason: String(row.reason ?? ""),
          outstandingAmount: Number(row.outstanding_amount ?? 0),
        })),
      ),
    [churn],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Win, loss and churn report"
        description="Where deals are won, where they are lost and why customers leave. The numbers come from the closed deals and the churn records your team already saved."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            <Trophy className="h-3.5 w-3.5" aria-hidden="true" /> Win rate
          </p>
          <p className="mt-2 text-2xl font-bold tabular">{formatPercent(overallRate, 0)}</p>
          <p className="mt-1 text-2xs text-muted-foreground">
            {totals.won} won · {totals.lost} lost
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">Won revenue</p>
          <p className="mt-2 text-2xl font-bold tabular">{formatCurrency(totals.wonValue, currency)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">Lost value</p>
          <p className="mt-2 text-2xl font-bold tabular">{formatCurrency(totals.lostValue, currency)}</p>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border px-5 py-4">
          <BarChart3 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-[15px] font-semibold tracking-tight">Win / loss by owner</h2>
        </div>
        {winLoss.length === 0 ? (
          <EmptyState title="No deals yet" description="Closed deals appear here with their owner and value." icon={BarChart3} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-2xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-5 py-2 font-semibold">Owner</th>
                  <th className="px-3 py-2 text-right font-semibold">Won</th>
                  <th className="px-3 py-2 text-right font-semibold">Lost</th>
                  <th className="px-3 py-2 text-right font-semibold">Open</th>
                  <th className="px-3 py-2 text-right font-semibold">Won value</th>
                  <th className="px-5 py-2 text-right font-semibold">Win rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {winLoss.map((row) => (
                  <tr key={row.owner}>
                    <td className="px-5 py-2.5 font-medium">{row.owner}</td>
                    <td className="px-3 py-2.5 text-right tabular">{row.wonCount}</td>
                    <td className="px-3 py-2.5 text-right tabular">{row.lostCount}</td>
                    <td className="px-3 py-2.5 text-right tabular">{row.openCount}</td>
                    <td className="px-3 py-2.5 text-right tabular">{formatCurrency(row.wonValue, currency)}</td>
                    <td className="px-5 py-2.5 text-right tabular">{formatPercent(row.winRate, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border px-5 py-4">
          <TrendingDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-[15px] font-semibold tracking-tight">Why customers leave</h2>
          <span className="text-2xs text-muted-foreground">{churn.length} records</span>
        </div>
        {churnError ? (
          <p role="alert" className="px-5 py-3 text-sm text-destructive">
            Churn records could not load: {churnError}
          </p>
        ) : reasons.length === 0 ? (
          <EmptyState
            icon={TrendingDown}
            title="No churn recorded"
            description="Record a departure from a deal to build this list."
          />
        ) : (
          <ul className="divide-y divide-border">
            {reasons.map((row) => (
              <li key={row.reason} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{row.reason}</p>
                  <div className="mt-1.5 h-1.5 w-full max-w-[280px] overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${Math.round((row.count / reasons[0].count) * 100)}%` }}
                    />
                  </div>
                </div>
                <span className="text-xs text-muted-foreground tabular">
                  {row.count} {row.count === 1 ? "customer" : "customers"}
                </span>
                <span className="text-sm font-semibold tabular">{formatCurrency(row.outstanding, currency)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
