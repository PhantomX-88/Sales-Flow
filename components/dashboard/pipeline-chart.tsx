"use client";

import * as React from "react";
import { Maximize2 } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useChartColors } from "@/lib/use-chart-colors";
import type { ChartColors } from "@/lib/use-chart-colors";
import { usePipeline } from "@/components/dashboard/pipeline-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import type { MonthlyRevenuePoint } from "@/lib/types";
import { formatCurrency, formatCurrencyAxis, formatCurrencyCompact } from "@/lib/utils";

type ChartRange = 3 | 6 | 12;

interface ChartTooltipProps {
  active?: boolean;
  label?: string | number;
  currency: "NGN" | "USD";
  payload?: { dataKey?: string | number; value?: number; name?: string }[];
  colors: ChartColors;
}

function ChartTooltip({ active, payload, label, currency, colors }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;

  return (
    <div className="min-w-[11rem] rounded-xl border border-border bg-popover p-3 shadow-popover">
      <p className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="mt-2 space-y-1.5">
        {payload.map((entry) => (
          <div key={String(entry.dataKey)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: entry.dataKey === "won" ? colors.won : colors.pipeline,
                }}
                aria-hidden="true"
              />
              {entry.name}
            </span>
            <span className="text-xs font-semibold tabular text-foreground">
              {formatCurrency(entry.value ?? 0, currency)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ChartPanel({
  data,
  currency,
  colors,
  monthlyTarget,
  months,
  rangeOptions,
  expanded,
  onRangeChange,
  onExpand,
}: {
  data: MonthlyRevenuePoint[];
  currency: "NGN" | "USD";
  colors: ChartColors;
  monthlyTarget: number;
  months: ChartRange;
  rangeOptions: ChartRange[];
  expanded: boolean;
  onRangeChange: (months: ChartRange) => void;
  onExpand: () => void;
}) {
  const totals = data.reduce(
    (sum, point) => ({ pipeline: sum.pipeline + point.pipeline, won: sum.won + point.won }),
    { pipeline: 0, won: 0 },
  );

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-border/70 p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-[15px] font-semibold tracking-tight">Revenue vs. target</h2>
          <p className="text-[13px] text-muted-foreground">
            Closed revenue and open pipeline · last {months} months
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-full bg-muted/75 p-1" aria-label="Chart range">
            {rangeOptions.map((range) => (
              <button
                key={range}
                type="button"
                aria-pressed={months === range}
                onClick={() => onRangeChange(range)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  months === range
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {range}M
              </button>
            ))}
          </div>
          {!expanded ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Expand revenue chart"
              title="Expand chart"
              onClick={onExpand}
            >
              <Maximize2 className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-2xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-primary" /> Pipeline
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-success" /> Closed revenue
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t border-dashed border-primary" /> Monthly target
          </span>
        </div>
        <div className="flex gap-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Pipeline</p>
            <p className="text-[13px] font-semibold tabular">{formatCurrencyCompact(totals.pipeline, currency)}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Closed</p>
            <p className="text-[13px] font-semibold tabular">{formatCurrencyCompact(totals.won, currency)}</p>
          </div>
        </div>
      </div>

      <div className={expanded ? "h-[min(62vh,560px)] p-5 pt-3" : "h-[300px] p-5 pt-3"}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="4 4" vertical={false} stroke={colors.grid} />
            <XAxis
              dataKey="month"
              tickFormatter={(value: string) => value.slice(5)}
              tickLine={false}
              axisLine={false}
              dy={8}
              tick={{ fill: colors.tick, fontSize: 12 }}
            />
            <YAxis
              tickFormatter={(value) => formatCurrencyAxis(value, currency)}
              tickLine={false}
              axisLine={false}
              width={56}
              tick={{ fill: colors.tick, fontSize: 12 }}
            />
            <Tooltip
              content={<ChartTooltip currency={currency} colors={colors} />}
              cursor={{ stroke: colors.grid, strokeWidth: 1, strokeDasharray: "4 4" }}
            />
            <ReferenceLine
              y={monthlyTarget}
              stroke={colors.pipeline}
              strokeDasharray="6 5"
              strokeWidth={1.5}
            />
            <Area
              type="monotone"
              dataKey="pipeline"
              name="Pipeline value"
              stroke={colors.pipeline}
              strokeWidth={2.5}
              fill={colors.pipeline}
              fillOpacity={0.1}
              activeDot={{ r: 4, strokeWidth: 2 }}
            />
            <Area
              type="monotone"
              dataKey="won"
              name="Closed revenue"
              stroke={colors.won}
              strokeWidth={2}
              fill={colors.won}
              fillOpacity={0.12}
              activeDot={{ r: 4, strokeWidth: 2 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

export function PipelineChart({
  className,
  rangeOptions = [6, 12],
}: {
  className?: string;
  rangeOptions?: ChartRange[];
}) {
  const { monthlyRevenue, isLoading, currency, forecast } = usePipeline();
  const [months, setMonths] = React.useState<ChartRange>(6);
  const [expanded, setExpanded] = React.useState(false);
  const colors = useChartColors();
  const data = React.useMemo(() => monthlyRevenue.slice(-months), [months, monthlyRevenue]);
  const monthlyTarget =
    forecast.target / (forecast.period === "annual" ? 12 : forecast.period === "quarterly" ? 3 : 1);

  if (isLoading) {
    return (
      <Card className={className}>
        <div className="space-y-2 p-5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-56" />
        </div>
        <div className="px-5 pb-5">
          <Skeleton className="h-[264px] w-full" />
        </div>
      </Card>
    );
  }

  const onRangeChange = (next: ChartRange) => setMonths(next);
  const onExpand = () => setExpanded((current) => !current);

  return (
    <>
      <div className={className}>
        {expanded ? (
          <div
            className="min-h-[340px] rounded-[22px] border-2 border-dashed border-primary/20 bg-card/30"
            aria-hidden="true"
          />
        ) : (
          <ChartPanel
            data={data}
            currency={currency}
            colors={colors}
            monthlyTarget={monthlyTarget}
            months={months}
            rangeOptions={rangeOptions}
            expanded={false}
            onRangeChange={onRangeChange}
            onExpand={onExpand}
          />
        )}
      </div>
      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent className="max-h-[94vh] w-[min(96vw,1200px)] max-w-none overflow-y-auto p-0">
          <DialogTitle className="sr-only">Expanded revenue vs. target chart</DialogTitle>
          <ChartPanel
            data={data}
            currency={currency}
            colors={colors}
            monthlyTarget={monthlyTarget}
            months={months}
            rangeOptions={rangeOptions}
            expanded
            onRangeChange={onRangeChange}
            onExpand={onExpand}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
