"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { usePipeline } from "@/components/dashboard/pipeline-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { Activity, ActivityType } from "@/lib/types";
import { cn } from "@/lib/utils";

type ScheduleKind = "Calls" | "Meetings" | "Tasks" | "Emails";
type CalendarEvent = {
  id: string;
  date: string;
  title: string;
  kind: ScheduleKind;
  owner: string;
  opportunityId?: string;
};

const ACTIVITY_KIND: Partial<Record<ActivityType, ScheduleKind>> = {
  call: "Calls",
  meeting: "Meetings",
  email: "Emails",
  "follow-up": "Tasks",
};
const EVENT_KINDS: (ScheduleKind | "All")[] = ["All", "Calls", "Meetings", "Tasks", "Emails"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function activityDate(activity: Activity) {
  return activity.dueDate ?? activity.createdAt?.slice(0, 10);
}

function startOfWeek(date: Date) {
  const mondayOffset = (date.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - mondayOffset));
}

export function ScheduleCalendar() {
  const { activities, opportunities, tasks, ownerNames, today, openOpportunity } = usePipeline();
  const [mode, setMode] = React.useState<"month" | "week">("month");
  const [activeKind, setActiveKind] = React.useState<(typeof EVENT_KINDS)[number]>("All");
  const [activeOwner, setActiveOwner] = React.useState("all");
  const [selectedDate, setSelectedDate] = React.useState(today);
  const [visibleMonth, setVisibleMonth] = React.useState(() => new Date(`${today}T00:00:00Z`));
  const opportunityById = React.useMemo(
    () => new Map(opportunities.map((opportunity) => [opportunity.id, opportunity])),
    [opportunities],
  );

  const events = React.useMemo<CalendarEvent[]>(() => {
    const activityEvents = activities.flatMap((activity) => {
      const kind = activity.nextStep ? "Tasks" : ACTIVITY_KIND[activity.type];
      const date = activityDate(activity);
      if (!kind || !date) return [];
      const opportunity = activity.opportunityId
        ? opportunityById.get(activity.opportunityId)
        : undefined;
      return [{
        id: activity.id,
        date,
        title: activity.nextStep ?? activity.text,
        kind,
        owner: opportunity?.owner ?? "Unassigned",
        opportunityId: activity.opportunityId,
      }];
    });
    const closeDateEvents = tasks.flatMap((task) => {
      if (task.id.startsWith("reminder-")) return [];
      const opportunity = opportunityById.get(task.opportunityId);
      if (!opportunity) return [];
      return [{
        id: task.id,
        date: opportunity.expectedCloseDate,
        title: task.title,
        kind: "Tasks" as const,
        owner: opportunity.owner,
        opportunityId: opportunity.id,
      }];
    });
    return [...activityEvents, ...closeDateEvents];
  }, [activities, opportunityById, tasks]);

  const filteredEvents = React.useMemo(
    () => events.filter((event) =>
      (activeKind === "All" || event.kind === activeKind) &&
      (activeOwner === "all" || event.owner === activeOwner),
    ),
    [activeKind, activeOwner, events],
  );

  const calendarDays = React.useMemo(() => {
    if (mode === "week") {
      const selected = new Date(`${selectedDate}T00:00:00Z`);
      const firstDay = startOfWeek(selected);
      return Array.from({ length: 7 }, (_, index) =>
        new Date(Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth(), firstDay.getUTCDate() + index)),
      );
    }
    const firstOfMonth = new Date(Date.UTC(
      visibleMonth.getUTCFullYear(),
      visibleMonth.getUTCMonth(),
      1,
    ));
    const firstDay = startOfWeek(firstOfMonth);
    return Array.from({ length: 42 }, (_, index) =>
      new Date(Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth(), firstDay.getUTCDate() + index)),
    );
  }, [mode, selectedDate, visibleMonth]);

  const selectedEvents = filteredEvents.filter((event) => event.date === selectedDate);
  const movePeriod = (direction: -1 | 1) => {
    if (mode === "week") {
      const date = new Date(`${selectedDate}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + direction * 7);
      setSelectedDate(dateKey(date));
      return;
    }
    const nextMonth = new Date(Date.UTC(
      visibleMonth.getUTCFullYear(),
      visibleMonth.getUTCMonth() + direction,
      1,
    ));
    setVisibleMonth(nextMonth);
    setSelectedDate(dateKey(nextMonth));
  };
  const monthLabel = visibleMonth.toLocaleDateString("en", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-4 border-b border-border/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">Team calendar</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Calls, meetings, tasks, and customer emails</p>
          </div>
          <div className="flex items-center gap-1 rounded-full bg-muted/75 p-1">
            {(["month", "week"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className={cn(
                  "rounded-full px-3 py-1.5 text-xs font-semibold capitalize transition-colors",
                  mode === value ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1">
            {EVENT_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={activeKind === kind}
                onClick={() => setActiveKind(kind)}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                  activeKind === kind ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted",
                )}
              >
                {kind}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="schedule-owner" className="text-xs text-muted-foreground">Rep</label>
            <select
              id="schedule-owner"
              value={activeOwner}
              onChange={(event) => setActiveOwner(event.target.value)}
              className="h-8 max-w-40 rounded-lg border border-border bg-card px-2 text-xs"
            >
              <option value="all">Everyone</option>
              {ownerNames.map((owner) => <option key={owner} value={owner}>{owner}</option>)}
            </select>
          </div>
        </div>
      </div>

      <div className="grid gap-0 xl:grid-cols-[minmax(0,1.55fr)_minmax(240px,0.65fr)]">
        <div className="min-w-0 p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="icon-sm" aria-label="Previous period" onClick={() => movePeriod(-1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <h3 className="min-w-36 text-center text-sm font-semibold">
                {mode === "month"
                  ? monthLabel
                  : new Date(`${selectedDate}T00:00:00Z`).toLocaleDateString("en", {
                      month: "long",
                      day: "numeric",
                      timeZone: "UTC",
                    })}
              </h3>
              <Button variant="ghost" size="icon-sm" aria-label="Next period" onClick={() => movePeriod(1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-full"
              onClick={() => {
                setSelectedDate(today);
                setVisibleMonth(new Date(`${today}T00:00:00Z`));
              }}
            >
              Today
            </Button>
          </div>

          <div className="grid grid-cols-7 border-b border-border/70 pb-2">
            {WEEKDAYS.map((day) => (
              <span key={day} className="text-center text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                {day}
              </span>
            ))}
          </div>
          <div className={cn("grid grid-cols-7 overflow-hidden rounded-b-xl border-x border-border/60", mode === "month" ? "" : "grid-rows-1")}>
            {calendarDays.map((date) => {
              const key = dateKey(date);
              const dayEvents = filteredEvents.filter((event) => event.date === key);
              const isOutsideMonth = mode === "month" && date.getUTCMonth() !== visibleMonth.getUTCMonth();
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setSelectedDate(key);
                    if (isOutsideMonth) {
                      setVisibleMonth(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)));
                    }
                  }}
                  aria-label={`${key}, ${dayEvents.length} scheduled items`}
                  aria-pressed={selectedDate === key}
                  className={cn(
                    "min-h-[76px] border-b border-r border-border/60 p-1.5 text-left transition-colors [&:nth-child(7n)]:border-r-0 sm:min-h-[92px] sm:p-2",
                    selectedDate === key && "bg-primary/[0.06]",
                    isOutsideMonth && "opacity-40",
                    "hover:bg-muted/70",
                  )}
                >
                  <span className={cn(
                    "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[11px] font-medium tabular",
                    key === today && "bg-primary text-primary-foreground",
                  )}>
                    {date.getUTCDate()}
                  </span>
                  <span className="mt-1 hidden space-y-1 sm:block">
                    {dayEvents.slice(0, 2).map((event) => (
                      <span key={event.id} className="block truncate rounded-md bg-primary/10 px-1.5 py-0.5 text-[9px] font-medium text-primary">
                        {event.title}
                      </span>
                    ))}
                    {dayEvents.length > 2 ? (
                      <span className="block px-1 text-[9px] text-muted-foreground">+{dayEvents.length - 2} more</span>
                    ) : null}
                  </span>
                  {dayEvents.length ? (
                    <span className="mt-1 flex justify-center sm:hidden">
                      <span className="h-1 w-1 rounded-full bg-primary" />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        <aside className="border-t border-border/70 bg-muted/25 p-4 sm:p-5 xl:border-l xl:border-t-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            {selectedDate === today ? "Today" : selectedDate}
          </p>
          <h3 className="mt-1 text-[17px] font-semibold tracking-tight">
            {selectedEvents.length} {selectedEvents.length === 1 ? "item" : "items"}
          </h3>
          <div className="mt-4 space-y-2">
            {selectedEvents.length ? selectedEvents.map((event) => (
              <button
                key={event.id}
                type="button"
                onClick={() => event.opportunityId && openOpportunity(event.opportunityId)}
                className="flex w-full items-start gap-3 rounded-xl border border-border/70 bg-card/80 p-3 text-left hover:border-primary/25"
              >
                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary" />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium leading-snug">{event.title}</span>
                  <span className="mt-1 block text-2xs text-muted-foreground">{event.kind} · {event.owner}</span>
                </span>
              </button>
            )) : (
              <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                No scheduled items for this date.
              </p>
            )}
          </div>
        </aside>
      </div>
    </Card>
  );
}
