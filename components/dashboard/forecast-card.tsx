"use client";

import { CircleCheck, ShieldAlert, Target } from "lucide-react";

import { usePipeline } from "@/components/dashboard/pipeline-provider";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn, daysBetween, formatCurrency, formatCurrencyCompact, formatPercent } from "@/lib/utils";

interface ForecastRowProps {
  label: string;
  value: number;
  currency: "NGN" | "USD";
  hint: string;
  tone?: "default" | "success" | "muted";
}

function ForecastRow({ label, value, currency, hint, tone = "default" }: ForecastRowProps) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="cursor-help border-b border-dotted border-border text-[13px] text-muted-foreground">
            {label}
          </span>
        </TooltipTrigger>
        <TooltipContent>{hint}</TooltipContent>
      </Tooltip>
      <span
        className={cn(
          "text-[13px] font-semibold tabular",
          tone === "success" && "on-success",
          tone === "muted" && "text-muted-foreground",
        )}
      >
        {formatCurrency(value, currency)}
      </span>
    </div>
  );
}

export function ForecastCard({ className }: { className?: string }) {
  const { forecast, isLoading, metadata, currency, today } = usePipeline();

  if (isLoading) {
    return (
      <Card className={className}>
        <div className="space-y-3 p-5">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-2 w-full" />
          <Skeleton className="h-3 w-52" />
        </div>
      </Card>
    );
  }

  const ringAttainment = Math.max(0, Math.min(forecast.attainmentPercent, 100));
  const isOnTrack = forecast.status === "on-track";
  const periodLabel = `${forecast.windowStart} → ${forecast.windowEnd}`;
  const daysRemaining = Math.max(daysBetween(forecast.windowEnd, today) + 1, 1);
  const dailyRunRate = Math.max(forecast.gapToTarget, 0) / daysRemaining;

  return (
    <Card className={cn("flex flex-col", className)}>        <div className="flex items-start justify-between gap-3 border-b border-border p-5">
        <div className="space-y-1">
          <h2 className="text-[15px] font-semibold tracking-tight">Forecast</h2>
          <p className="text-[13px] text-muted-foreground">
            {metadata.period} · {periodLabel} · target {formatCurrencyCompact(forecast.target, currency)}
          </p>
        </div>
        <Badge variant={isOnTrack ? "success" : "warning"} className="shrink-0">
          {isOnTrack ? (
            <CircleCheck className="h-3 w-3" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-3 w-3" aria-hidden="true" />
          )}
          {isOnTrack ? "On track" : "At risk"}
        </Badge>
      </div>

      <div className="space-y-4 p-5">
        <div className="flex items-center gap-4">
          <div
            className="flex h-[92px] w-[92px] shrink-0 items-center justify-center rounded-full p-[7px]"
            style={{
              background: `conic-gradient(hsl(var(--primary)) ${ringAttainment}%, hsl(var(--muted)) 0)`,
            }}
            role="img"
            aria-label={`${formatPercent(forecast.attainmentPercent, 0)} of target attained`}
          >
            <div className="flex h-full w-full flex-col items-center justify-center rounded-full bg-card">
              <span className="text-[19px] font-bold leading-none tabular">
                {formatPercent(forecast.attainmentPercent, 0)}
              </span>
              <span className="mt-1 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                attained
              </span>
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Closed revenue
            </p>
            <p className="mt-1 text-[21px] font-bold leading-tight tracking-tight tabular">
              {formatCurrencyCompact(forecast.closedRevenue, currency)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              of {formatCurrencyCompact(forecast.target, currency)} target
            </p>
            <p className="mt-2 text-2xs font-medium text-muted-foreground">
              {forecast.gapToTarget > 0
                ? `${formatCurrencyCompact(forecast.gapToTarget, currency)} remaining`
                : "Target exceeded"}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-primary/10 bg-primary/[0.045] px-3.5 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Daily run-rate pace
          </p>
          <p className="mt-1 text-[15px] font-bold tabular text-primary">
            {forecast.gapToTarget > 0
              ? `Needs ${formatCurrency(dailyRunRate, currency)} / day`
              : "Target pace achieved"}
          </p>
          <p className="mt-1 text-2xs text-muted-foreground">
            {daysRemaining} {daysRemaining === 1 ? "day" : "days"} left in this target period
          </p>
        </div>

        <div className="divide-y divide-border rounded-lg border border-border bg-muted/30 px-3.5 py-1">
          <ForecastRow
            label="Commit"
            value={forecast.commit}
            currency={currency}
            hint="Open deals in this period rated 85% or higher — a planning label for late-stage bets, not a guarantee"
            tone="default"
          />
          <ForecastRow
            label="Best case"
            value={forecast.bestCase}
            currency={currency}
            hint="Every open deal in this period closing at full value"
          />
          <ForecastRow
            label="Weighted forecast"
            value={forecast.weightedForecast}
            currency={currency}
            hint={`Σ amount × probability for open deals expected to close within ${periodLabel} (closed deals excluded)`}
          />
          <ForecastRow
            label="Gap to target"
            value={forecast.gapToTarget}
            currency={currency}
            hint="Target minus closed-won revenue inside this period"
            tone="muted"
          />
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-border bg-card p-3">
          <span
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-full",
              isOnTrack ? "icon-soft-success" : "icon-soft-warning",
            )}
            aria-hidden="true"
          >
            <Target className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold">
              Projected target coverage {formatPercent(forecast.projectedCoveragePercent, 0)}
            </p>
            <p className="text-2xs text-muted-foreground">
              Closed revenue + weighted forecast ÷ {forecast.period} target — a plain ratio, not a
              probability. {forecast.openInPeriodCount} open{" "}
              {forecast.openInPeriodCount === 1 ? "deal" : "deals"} closing {periodLabel}.
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}
