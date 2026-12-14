"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  Building2,
  CalendarClock,
  CalendarDays,
  History,
  TrendingDown,
  ChevronUp,
  Download,
  LogOut,
  LayoutDashboard,
  ListChecks,
  ReceiptText,
  KanbanSquare,
  Plus,
  RotateCcw,
  ShieldCheck,
  Settings,
  Search,
  Star,
  Phone,
  TrendingUp,
  UserRound,
  Users,
} from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { EmailComposerAction } from "@/components/dashboard/email-composer-action";
import { OwnerAvatar } from "@/components/dashboard/owner-avatar";
import { usePipeline } from "@/components/dashboard/pipeline-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { favoriteChangeEventName, readFavoriteIds } from "@/lib/favorites";
import type { DashboardView } from "@/lib/types";
import { cn, formatCurrencyCompact, formatPercent } from "@/lib/utils";

interface NavItem {
  key: DashboardView;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: number;
}

export const SIDEBAR_WIDTH = 76;

function useNavSections(): { label: string; items: NavItem[] }[] {
  const { tasks, pendingDeletionCount } = usePipeline();
  const { membershipRole } = useAuth();
  const isManager = membershipRole === "owner" || membershipRole === "admin";

  // The finance team works from one place: invoices and the money on them.
  if (membershipRole === "finance") {
    return [
      {
        label: "Finance",
        items: [{ key: "invoices", label: "Invoices", icon: ReceiptText }],
      },
      {
        label: "Account",
        items: [{ key: "settings", label: "Settings", icon: Settings }],
      },
    ];
  }

  return [
    {
      label: "Workspace",
      items: [
        { key: "overview", label: "Overview", icon: LayoutDashboard },
        { key: "pipeline", label: "Pipeline", icon: KanbanSquare },
        { key: "accounts", label: "Customers", icon: Building2 },
        { key: "activities", label: "Activity feed", icon: Activity },
        { key: "forecast", label: "Growth", icon: TrendingUp },
        ...(isManager
          ? [
              { key: "churn" as const, label: "Churn", icon: TrendingDown },
              { key: "reports" as const, label: "Reports", icon: BarChart3 },
            ]
          : []),
      ],
    },
    {
      label: "Management",
      items: [
        { key: "tasks", label: "Schedule", icon: ListChecks, badge: tasks.length },
        ...(isManager
          ? [
              { key: "invoices" as const, label: "Invoices", icon: ReceiptText },
              { key: "team" as const, label: "Team", icon: Users },
              {
                key: "approvals" as const,
                label: "Approvals",
                icon: ShieldCheck,
                badge: pendingDeletionCount || undefined,
              },
              { key: "audit" as const, label: "Audit log", icon: History },
            ]
          : []),
        { key: "settings", label: "Settings", icon: Settings },
      ],
    },
  ];
}

interface SidebarContentProps {
  activeView: DashboardView;
  onNavigate: (view: DashboardView) => void;
  className?: string;
}

export function SidebarContent({ activeView, onNavigate, className }: SidebarContentProps) {
  const sections = useNavSections();
  const { forecast, filtered, exportCsv, updateFilter, setView, currency } =
    usePipeline();
  const { signOut, membershipRole, displayName } = useAuth();
  const router = useRouter();

  const currentUser = displayName ?? "Team member";
  const attainment = Math.min(Math.round(forecast.attainmentPercent), 100);

  return (
    <div className={cn("flex h-full flex-col bg-sidebar text-sidebar-foreground", className)}>
      <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-5">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-[15px] font-bold text-primary-foreground">
          S
        </span>
        <span className="flex flex-col leading-tight">
          <span className="text-[15px] font-semibold tracking-tight">SalesFlow</span>
          <span className="text-2xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Revenue OS
          </span>
        </span>
      </div>

      <nav aria-label="Main navigation" className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {sections.map((section) => (
          <div key={section.label} className="space-y-1">
            <p className="px-2.5 text-2xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {section.label}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const isActive = activeView === item.key;
                const Icon = item.icon;

                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => onNavigate(item.key)}
                      className={cn(
                        "group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors duration-150",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                        isActive
                          ? "bg-primary font-semibold text-primary-foreground shadow-sm"
                          : "font-medium text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-foreground",
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          isActive ? "text-primary-foreground" : "text-sidebar-foreground/50 group-hover:text-foreground",
                        )}
                        aria-hidden="true"
                      />
                      <span className="flex-1 text-left">{item.label}</span>
                      {item.badge ? (
                        <span className="rounded-full soft-danger">
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}

        <div className="mx-0.5 rounded-xl border border-sidebar-border bg-muted/50 p-3.5">
          <div className="flex items-center justify-between text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            <span>{forecast.target ? `${forecast.period} target` : "Target"}</span>
            <span className="tabular text-foreground">{formatPercent(attainment, 0)}</span>
          </div>
          <p className="mt-2 text-sm font-semibold tabular">
            {formatCurrencyCompact(forecast.closedRevenue, currency)}
            <span className="text-muted-foreground">
              {" "}
              / {formatCurrencyCompact(forecast.target, currency)}
            </span>
          </p>
          <Progress
            value={attainment}
            className="mt-2.5 h-1.5"
            indicatorClassName={
              forecast.status === "on-track" ? "fill-success" : "fill-warning"
            }
          />
          <p className="mt-2 text-2xs text-muted-foreground">
            {forecast.status === "on-track" ? "Tracking to target" : "Behind target"} ·{" "}
            {formatCurrencyCompact(forecast.gapToTarget, currency)} to go
          </p>
        </div>
      </nav>

      <div className="shrink-0 border-t border-sidebar-border p-3">
        <div className="flex items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-2 text-left transition-colors duration-150 hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                aria-label="Open user menu"
              >
                <OwnerAvatar name={currentUser} size="md" />
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="truncate text-[13px] font-semibold">{currentUser}</span>
                  <span className="truncate text-2xs text-muted-foreground">
                    {membershipRole ? membershipRole.split("_").map((part) => part[0].toUpperCase() + part.slice(1)).join(" ") : "Member"}
                  </span>
                </span>
                <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="w-[15rem]">
              <DropdownMenuLabel>Signed in as {currentUser}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  updateFilter("owner", currentUser);
                  setView("pipeline");
                }}
              >
                <UserRound />
                My open pipeline
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  exportCsv(
                    filtered.filter((opportunity) => opportunity.owner === currentUser),
                    `salesflow-${currentUser.split(" ")[0].toLowerCase()}-pipeline.csv`,
                  )
                }
              >
                <Download />
                Export my pipeline
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setView("settings")}>
                <Settings />
                Workspace settings
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  signOut();
                  router.replace("/");
                }}
              >
                <LogOut />
                Log out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ThemeToggle />
        </div>
      </div>

    </div>
  );
}

function DockAction({
  label,
  children,
  onClick,
  active = false,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
            active
              ? "bg-primary/15 text-primary"
              : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Compact desktop action rail; full navigation remains available in the topbar & mobile drawer. */
export function Sidebar(props: SidebarContentProps) {
  const {
    openCreateDialog,
    setView,
    opportunities,
    accounts,
    accountRecords,
    openOpportunity,
    setSearchQuery,
  } = usePipeline();
  const { organizationId, membershipRole } = useAuth();
  const isFinance = membershipRole === "finance";
  const [favoriteIds, setFavoriteIds] = React.useState<string[]>([]);
  const favorites = React.useMemo(
    () => favoriteIds.flatMap<{ id: string; label: string; type: "deal" | "customer" }>((id) => {
      const opportunity = opportunities.find((item) => item.id === id);
      if (opportunity) return [{ id, label: opportunity.company, type: "deal" }];
      const account = accountRecords.find((item) => item.id === id);
      if (account) return [{ id, label: account.name, type: "customer" }];
      const accountSummary = accounts.find((item) => item.company.trim().toLowerCase() === id);
      return accountSummary ? [{ id, label: accountSummary.company, type: "customer" }] : [];
    }),
    [accountRecords, accounts, favoriteIds, opportunities],
  );

  React.useEffect(() => {
    const refreshFavorites = () => setFavoriteIds(readFavoriteIds());
    refreshFavorites();
    window.addEventListener(favoriteChangeEventName(), refreshFavorites);
    return () => window.removeEventListener(favoriteChangeEventName(), refreshFavorites);
  }, []);

  const openSearch = () => window.dispatchEvent(new Event("salesflow:open-search"));
  return (
    <aside
      className="fixed inset-y-0 left-0 z-30 hidden w-[76px] flex-col items-center justify-between border-r border-border/80 bg-sidebar/95 py-3.5 backdrop-blur-md lg:flex"
      data-active-view={props.activeView}
      aria-label="Quick actions"
    >
      <div className="flex w-full flex-1 flex-col items-center gap-2 overflow-y-auto px-2">
        <button
          type="button"
          onClick={() => setView(isFinance ? "invoices" : "overview")}
          aria-label="SalesFlow home"
          className="mb-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          S
        </button>

        {isFinance ? (
          <DockAction
            label="Invoices"
            active={props.activeView === "invoices"}
            onClick={() => setView("invoices")}
          >
            <ReceiptText className="h-[18px] w-[18px]" />
          </DockAction>
        ) : (
          <>
        <DockAction label="Search workspace" onClick={openSearch}>
          <Search className="h-[18px] w-[18px]" />
        </DockAction>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title="Quick create"
              aria-label="Quick create"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <Plus className="h-5 w-5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" className="w-52">
            <DropdownMenuItem onSelect={openCreateDialog}><Plus /> New deal</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => {
              setView("tasks");
              window.setTimeout(() => window.dispatchEvent(new Event("salesflow:open-followup")), 0);
            }}><CalendarClock /> New task</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => {
              setView("accounts");
              window.setTimeout(() => window.dispatchEvent(new Event("salesflow:open-customer")), 0);
            }}><Building2 /> New customer</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => window.dispatchEvent(new Event("salesflow:open-log-call"))}>
              <Phone /> Log call
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title="Favorites"
              aria-label={`Favorites${favorites.length ? `, ${favorites.length} saved` : ""}`}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <Star className="h-[18px] w-[18px]" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" className="w-64">
            <DropdownMenuLabel>Favorites</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {favorites.length ? favorites.map((favorite) => (
              <DropdownMenuItem
                key={`${favorite.type}-${favorite.id}`}
                onSelect={() => {
                  if (favorite.type === "deal") openOpportunity(favorite.id);
                  else {
                    setSearchQuery(favorite.label);
                    setView("accounts");
                  }
                }}
              >
                <Star className="fill-current text-primary" />
                <span className="truncate">{favorite.label}</span>
                <span className="ml-auto text-[10px] text-muted-foreground">{favorite.type}</span>
              </DropdownMenuItem>
            )) : (
              <p className="px-2 py-3 text-xs text-muted-foreground">
                Star a deal from its detail panel to keep it here.
              </p>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <DockAction label="Today's agenda" active={props.activeView === "tasks"} onClick={() => setView("tasks")}>
          <CalendarDays className="h-[18px] w-[18px]" />
        </DockAction>
        <DockAction label="Pipeline" active={props.activeView === "pipeline"} onClick={() => setView("pipeline")}>
          <KanbanSquare className="h-[18px] w-[18px]" />
        </DockAction>
          </>
        )}
      </div>

      <div className="mt-2 flex w-full shrink-0 flex-col items-center gap-2 border-t border-sidebar-border pt-3">
        <DockAction label="Settings" active={props.activeView === "settings"} onClick={() => setView("settings")}>
          <Settings className="h-[18px] w-[18px]" />
        </DockAction>
        {organizationId && !isFinance ? (
          <EmailComposerAction
            organizationId={organizationId}
            label="Compose email"
            compact
          />
        ) : null}
        <ThemeToggle />
      </div>
    </aside>
  );
}
