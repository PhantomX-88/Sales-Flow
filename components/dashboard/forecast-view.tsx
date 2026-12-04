"use client";

import { ForecastCard } from "@/components/dashboard/forecast-card";
import { PageHeader } from "@/components/dashboard/page-header";
import { PipelineChart } from "@/components/dashboard/pipeline-chart";
import { PipelineFunnel } from "@/components/dashboard/pipeline-funnel";
import { usePipeline } from "@/components/dashboard/pipeline-provider";
import { SalesPerformance } from "@/components/dashboard/sales-performance";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";
import { formatCurrency, formatCurrencyCompact, formatPercent, pluralize } from "@/lib/utils";

export function ForecastView() {
  const {
    forecast,
    metrics,
    metadata,
    currency,
    opportunities,
    accountRecords,
    accounts,
    today,
    exportCsv,
  } = usePipeline();

  const wonDeals = opportunities.filter((opportunity) => opportunity.stage === "Closed Won");
  const industryByCompany = new Map(
    accountRecords.map((account) => [account.name.trim().toLowerCase(), account.industry?.trim() || "Unspecified"]),
  );
  const segmentRevenue = [...wonDeals.reduce((totals, opportunity) => {
    const industry = industryByCompany.get(opportunity.company.trim().toLowerCase()) ?? "Unspecified";
    totals.set(industry, (totals.get(industry) ?? 0) + opportunity.value);
    return totals;
  }, new Map<string, number>())]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);
  const leadSourceTotals = [...opportunities.reduce((totals, opportunity) => {
    const source = opportunity.leadSource.trim() || "Unspecified";
    const current = totals.get(source) ?? { value: 0, count: 0 };
    totals.set(source, { value: current.value + opportunity.value, count: current.count + 1 });
    return totals;
  }, new Map<string, { value: number; count: number }>())]
    .map(([label, totals]) => ({ label, ...totals }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);
  const topCustomers = [...accounts]
    .filter((account) => account.wonValue > 0)
    .sort((a, b) => b.wonValue - a.wonValue)
    .slice(0, 5);
  const currentDate = new Date(`${today}T00:00:00Z`);
  const winRateTrend = Array.from({ length: 6 }, (_, index) => {
    const monthDate = new Date(Date.UTC(currentDate.getUTCFullYear(), currentDate.getUTCMonth() - 5 + index, 1));
    const monthKey = monthDate.toISOString().slice(0, 7);
    const closedThisMonth = opportunities.filter(
      (opportunity) => opportunity.closedDate?.slice(0, 7) === monthKey,
    );
    const wonThisMonth = closedThisMonth.filter((opportunity) => opportunity.stage === "Closed Won").length;
    return {
      label: monthDate.toLocaleDateString("en", { month: "short", timeZone: "UTC" }),
      rate: closedThisMonth.length ? (wonThisMonth / closedThisMonth.length) * 100 : 0,
      count: closedThisMonth.length,
    };
  });
  const maxSegmentRevenue = Math.max(...segmentRevenue.map((item) => item.value), 1);
  const maxSourceRevenue = Math.max(...leadSourceTotals.map((item) => item.value), 1);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Growth"
        description={`Commit, best case and weighted pipeline against the ${metadata.period.toLowerCase()} target for ${forecast.windowStart} → ${forecast.windowEnd}. Open deals count only when their expected close date falls inside that window.`}
      >
        <Button variant="outline" className="h-9" onClick={() => exportCsv()}>
          <Download className="h-4 w-4" /> Export CSV
        </Button>
      </PageHeader>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            Open pipeline
          </p>
          <p className="mt-1 text-[22px] font-bold leading-none tabular">
            {formatCurrency(metrics.pipelineValue, currency)}
          </p>
          <p className="mt-2 text-2xs text-muted-foreground">
            {metrics.openCount} {pluralize(metrics.openCount, "open deal")}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            Weighted coverage of gap
          </p>
          <p className="mt-1 text-[22px] font-bold leading-none tabular">
            {forecast.gapToTarget
              ? `${(forecast.weightedForecast / forecast.gapToTarget).toFixed(1)}x`
              : "Target met"}
          </p>
          <p className="mt-2 text-2xs text-muted-foreground">
            Weighted forecast ÷ {formatCurrency(forecast.gapToTarget, currency)} still needed to
            hit target
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            Win rate
          </p>
          <p className="mt-1 text-[22px] font-bold leading-none tabular">
            {formatPercent(metrics.winRate)}
          </p>
          <p className="mt-2 text-2xs text-muted-foreground">
            {metrics.wonCount} won · {metrics.lostCount} lost
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.6fr_1fr]">
        <PipelineChart rangeOptions={[3, 6, 12]} />
        <ForecastCard />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.6fr_1fr]">
        <SalesPerformance />
        <PipelineFunnel />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="border-b border-border/70 p-5">
            <h2 className="text-[15px] font-semibold tracking-tight">Revenue by segment</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Closed-won value by customer industry</p>
          </div>
          <div className="space-y-4 p-5">
            {segmentRevenue.length ? segmentRevenue.map((segment) => (
              <div key={segment.label} className="space-y-1.5">
                <div className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="truncate font-medium">{segment.label}</span>
                  <span className="tabular text-muted-foreground">{formatCurrencyCompact(segment.value, currency)}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${Math.max((segment.value / maxSegmentRevenue) * 100, 4)}%` }}
                  />
                </div>
              </div>
            )) : <p className="text-sm text-muted-foreground">Closed-won revenue will appear as deals are completed.</p>}
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-border/70 p-5">
            <h2 className="text-[15px] font-semibold tracking-tight">Lead sources</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Open and closed pipeline attributed to each source</p>
          </div>
          <div className="space-y-4 p-5">
            {leadSourceTotals.length ? leadSourceTotals.map((source) => (
              <div key={source.label} className="space-y-1.5">
                <div className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="truncate font-medium">{source.label}<span className="ml-1.5 text-xs text-muted-foreground">{source.count}</span></span>
                  <span className="tabular text-muted-foreground">{formatCurrencyCompact(source.value, currency)}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary/75"
                    style={{ width: `${Math.max((source.value / maxSourceRevenue) * 100, 4)}%` }}
                  />
                </div>
              </div>
            )) : <p className="text-sm text-muted-foreground">Lead-source attribution will appear as deals are added.</p>}
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-border/70 p-5">
            <h2 className="text-[15px] font-semibold tracking-tight">Win-rate trend</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Closed-won deals as a share of all recorded closes</p>
          </div>
          <div className="grid grid-cols-6 gap-2 p-5">
            {winRateTrend.map((month) => (
              <div key={month.label} className="flex min-w-0 flex-col items-center gap-2">
                <span className="text-[10px] font-semibold tabular text-muted-foreground">{formatPercent(month.rate, 0)}</span>
                <div className="flex h-24 w-full items-end rounded-xl bg-muted/70 p-1">
                  <div
                    className="w-full rounded-lg bg-primary"
                    style={{ height: `${Math.max(month.rate, month.count ? 6 : 2)}%` }}
                    title={`${month.count} closed deals`}
                  />
                </div>
                <span className="text-[10px] font-medium text-muted-foreground">{month.label}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-border/70 p-5">
            <h2 className="text-[15px] font-semibold tracking-tight">Top customers</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Customers ranked by closed-won value</p>
          </div>
          <ol className="divide-y divide-border/70">
            {topCustomers.length ? topCustomers.map((customer, index) => (
              <li key={customer.company} className="flex items-center gap-3 px-5 py-3.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{customer.company}</span>
                <span className="shrink-0 text-[13px] font-semibold tabular">
                  {formatCurrencyCompact(customer.wonValue, currency)}
                </span>
              </li>
            )) : (
              <li className="px-5 py-8 text-center text-sm text-muted-foreground">Won customer revenue will appear here.</li>
            )}
          </ol>
        </Card>
      </div>
    </div>
  );
}
