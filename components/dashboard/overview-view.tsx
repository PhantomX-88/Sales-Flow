"use client";

import { AlertCircle, ArrowUpRight, CircleDollarSign, Target } from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { ForecastCard } from "@/components/dashboard/forecast-card";
import { NeedsAttentionCard } from "@/components/dashboard/needs-attention";
import { TasksActivityCard, PriorityDealsCard } from "@/components/dashboard/overview-lists";
import { PersonalTargetCard } from "@/components/dashboard/personal-target-card";
import { PipelineChart } from "@/components/dashboard/pipeline-chart";
import { PipelineFunnel } from "@/components/dashboard/pipeline-funnel";
import { usePipeline } from "@/components/dashboard/pipeline-provider";
import { SalesPerformance } from "@/components/dashboard/sales-performance";
import { Button } from "@/components/ui/button";
import { formatCurrencyCompact, formatPercent } from "@/lib/utils";

export function OverviewView() {
  const { displayName, organization, membershipRole } = useAuth();
  const { openCreateDialog, forecast, metrics, attention, currency } = usePipeline();
  const firstName = displayName && !displayName.includes("@") ? displayName.trim().split(/\s+/)[0] : null;
  const isAdmin = membershipRole === "owner" || membershipRole === "admin";
  const greetingName = isAdmin
    ? organization?.name?.trim() || "Your company"
    : firstName ?? "Team member";

  return (
    <div className="space-y-5 pb-10">
      <header className="flex flex-col gap-5 rounded-[26px] border border-border/80 bg-card/85 px-5 py-5 shadow-sm backdrop-blur-sm sm:px-7 sm:py-6 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-primary">
            Your revenue workspace
          </p>
          <h1 className="text-[30px] font-bold leading-[1.02] tracking-[-0.045em] sm:text-[38px]">
            Good to see you,
            <br />
            <span className="text-primary">{greetingName}.</span>
          </h1>
          <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-muted-foreground sm:text-sm">
            A clear view of what is moving, what needs a follow-up, and how the team is tracking.
          </p>
        </div>

        <div className="flex flex-col gap-3 xl:items-end">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-2xl border border-border/70 bg-background/65 px-3.5 py-2.5">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                <Target className="h-3 w-3 text-primary" /> Quota reached
              </p>
              <p className="mt-1 text-[16px] font-bold tabular">{formatPercent(forecast.attainmentPercent, 0)}</p>
            </div>
            <div className="rounded-2xl border border-border/70 bg-background/65 px-3.5 py-2.5">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                <CircleDollarSign className="h-3 w-3 text-primary" /> Open pipeline
              </p>
              <p className="mt-1 text-[16px] font-bold tabular">{formatCurrencyCompact(metrics.pipelineValue, currency)}</p>
            </div>
            <div className="rounded-2xl border border-border/70 bg-background/65 px-3.5 py-2.5">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                <AlertCircle className="h-3 w-3 text-primary" /> Needs attention
              </p>
              <p className="mt-1 text-[16px] font-bold tabular">{attention.length} deals</p>
            </div>
          </div>
          <Button className="h-10 w-full rounded-full px-5 sm:w-auto" onClick={openCreateDialog}>
            New deal <ArrowUpRight className="h-4 w-4" />
          </Button>
        </div>
      </header>

      <PersonalTargetCard />

      <section aria-label="Revenue and quota" className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <PipelineChart className="xl:col-span-8" />
        <ForecastCard className="xl:col-span-4" />
      </section>

      <section aria-label="Priority deals and stage mix" className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <PriorityDealsCard className="xl:col-span-7" />
        <PipelineFunnel className="xl:col-span-5" />
      </section>

      <section aria-label="Team performance and follow-ups" className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SalesPerformance />
        <TasksActivityCard />
      </section>

      <NeedsAttentionCard />
    </div>
  );
}
