"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  Building2,
  Download,
  History,
  KanbanSquare,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  ReceiptText,
  Search,
  ShieldCheck,
  Settings,
  TrendingDown,
  TrendingUp,
  UserRound,
  Users,
  X,
} from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { NotificationMenu } from "@/components/dashboard/notification-menu";
import { ACTIVITY_STYLES } from "@/components/dashboard/activity-feed";
import { OwnerAvatar } from "@/components/dashboard/owner-avatar";
import { usePipeline } from "@/components/dashboard/pipeline-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { canAccessView, navSectionsForRole } from "@/lib/navigation";
import type { DashboardView } from "@/lib/types";
import { pluralize } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

interface SearchFieldProps {
  inputRef?: React.RefObject<HTMLInputElement>;
  className?: string;
  showShortcutHint?: boolean;
}

function roleLabel(role: string | null) {
  if (!role) return "Member";
  return role.split("_").map((part) => part[0].toUpperCase() + part.slice(1)).join(" ");
}

function SearchField({ inputRef, className, showShortcutHint }: SearchFieldProps) {
  const { searchQuery, setSearchQuery, totalFiltered, setView, view } = usePipeline();

  return (
    <div className={className}>
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          ref={inputRef}
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search deals, customers..."
          aria-label="Search opportunities by company, contact, owner, stage or lead source"
          className="pl-9 pr-20 [&::-webkit-search-cancel-button]:hidden"
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {showShortcutHint && !searchQuery ? (
            <kbd className="hidden select-none items-center gap-0.5 rounded border border-border bg-muted px-1.5 py-0.5 text-2xs font-medium text-muted-foreground lg:inline-flex">
              ⌘K
            </kbd>
          ) : null}
        </div>
      </div>

      {searchQuery ? (
        <button
          type="button"
          onClick={() => view !== "pipeline" && setView("pipeline")}
          className="mt-1.5 rounded text-2xs font-medium text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          {totalFiltered} matching {pluralize(totalFiltered, "opportunity", "opportunities")}
          {view === "pipeline" ? "" : " · view pipeline"}
        </button>
      ) : null}
    </div>
  );
}

const NAV_ICONS: Record<DashboardView, typeof Activity> = {
  overview: LayoutDashboard,
  pipeline: KanbanSquare,
  accounts: Building2,
  activities: Activity,
  forecast: TrendingUp,
  tasks: ListChecks,
  team: Users,
  approvals: ShieldCheck,
  invoices: ReceiptText,
  churn: TrendingDown,
  reports: BarChart3,
  audit: History,
  settings: Settings,
};

export function Topbar({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const {
    exportCsv,
    setView,
    updateFilter,
    searchQuery,
    view,
    activities,
    openOpportunity,
    openActivityLog,
    opportunities,
    accountRecords,
    accounts,
    setSearchQuery,
  } = usePipeline();
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const router = useRouter();
  const { signOut, organization, membershipRole, displayName } = useAuth();
  const [activityOpen, setActivityOpen] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [logCallOpen, setLogCallOpen] = React.useState(false);
  const [callOpportunityId, setCallOpportunityId] = React.useState("");
  const openOpportunities = opportunities.filter(
    (opportunity) => opportunity.stage !== "Closed Won" && opportunity.stage !== "Closed Lost",
  );

  React.useEffect(() => {
    // Sales-only shortcuts stay quiet for the finance team.
    if (!canAccessView(membershipRole, "pipeline")) return;
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 0);
      }
    };

    const openSearch = () => {
      setSearchOpen(true);
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    };
    const openCallDialog = () => setLogCallOpen(true);
    window.addEventListener("keydown", handleShortcut);
    window.addEventListener("salesflow:open-search", openSearch);
    window.addEventListener("salesflow:open-log-call", openCallDialog);
    return () => {
      window.removeEventListener("keydown", handleShortcut);
      window.removeEventListener("salesflow:open-search", openSearch);
      window.removeEventListener("salesflow:open-log-call", openCallDialog);
    };
  }, [membershipRole]);

  React.useEffect(() => {
    if (logCallOpen && !openOpportunities.some((opportunity) => opportunity.id === callOpportunityId)) {
      setCallOpportunityId(openOpportunities[0]?.id ?? "");
    }
  }, [callOpportunityId, logCallOpen, openOpportunities]);

  React.useEffect(() => {
    if (!searchOpen) return;
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  }, [searchOpen]);

  const currentUser = displayName ?? "Account";
  // Every role reads the same navigation list as the sidebar.
  const salesTools = canAccessView(membershipRole, "pipeline");
  const allNavItems = navSectionsForRole(membershipRole).flatMap((section) => section.items);
  const PRIMARY_KEYS: DashboardView[] = ["overview", "pipeline", "accounts", "tasks", "forecast"];
  const primaryItems = allNavItems.filter((item) => PRIMARY_KEYS.includes(item.key));
  const visiblePrimary = primaryItems.length
    ? primaryItems
    : allNavItems.filter((item) => item.key !== "settings");
  const primaryNavigation = visiblePrimary.map((item) => ({
    label: item.label,
    view: item.key,
    active: view === item.key,
  }));
  const moreItems = allNavItems.filter(
    (item) => item.key !== "settings" && !visiblePrimary.some((primary) => primary.key === item.key),
  );
  const query = searchQuery.trim().toLowerCase();
  const matchingDeals = query
    ? opportunities.filter((opportunity) =>
        [opportunity.company, opportunity.contact, opportunity.owner, opportunity.email ?? ""]
          .some((value) => value.toLowerCase().includes(query)),
      ).slice(0, 5)
    : [];
  const matchingCustomers = query
    ? [
        ...accountRecords.map((account) => ({ id: account.id, name: account.name })),
        ...accounts
          .filter((account) => !accountRecords.some(
            (record) => record.name.trim().toLowerCase() === account.company.trim().toLowerCase(),
          ))
          .map((account) => ({ id: account.company.trim().toLowerCase(), name: account.company })),
      ]
        .filter((account) => account.name.toLowerCase().includes(query))
        .slice(0, 5)
    : [];
  const matchingPages = primaryNavigation.filter((item) =>
    item.label.toLowerCase().includes(query),
  );

  const isMoreActive = view === "settings" || moreItems.some((item) => item.key === view);

  return (
    <header className="sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur-xl supports-[backdrop-filter]:bg-background/75">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
        >
          <Menu className="h-5 w-5" />
        </Button>

        <div className="flex min-w-0 shrink-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground shadow-sm lg:hidden">
            S
          </span>
          <div className="hidden min-w-0 sm:block">
            <p className="truncate text-[14px] font-bold leading-tight tracking-tight">SalesFlow</p>
            <p className="mt-0.5 truncate text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {organization?.tag || "Revenue workspace"}
            </p>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="hidden min-w-0 flex-1 items-center justify-center lg:flex">
          <div className="flex items-center gap-1 rounded-full border border-border/75 bg-card/85 p-1 shadow-sm">
            {primaryNavigation.map((item) => (
              <button
                key={item.label}
                type="button"
                aria-current={item.active ? "page" : undefined}
                onClick={() => setView(item.view)}
                className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-semibold transition-colors xl:px-3.5 ${
                  item.active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {item.label}
              </button>
            ))}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className={`h-8 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold ${
                    isMoreActive
                      ? "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 hover:text-primary-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  More
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {moreItems.map((item) => {
                  const Icon = NAV_ICONS[item.key];
                  return (
                    <DropdownMenuItem key={item.key} onSelect={() => setView(item.key)}>
                      <Icon /> {item.label}
                    </DropdownMenuItem>
                  );
                })}
                <DropdownMenuItem onSelect={() => setView("settings")}><Settings /> Settings</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
          <div className="lg:hidden">
            <ThemeToggle />
          </div>
          {salesTools ? (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-foreground"
                    aria-label="Search workspace"
                    onClick={() => setSearchOpen(true)}
                  >
                    <Search className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Search · Ctrl K</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-foreground"
                    aria-label="Open recent activity"
                    onClick={() => setActivityOpen(true)}
                  >
                    <Activity className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Recent activity</TooltipContent>
              </Tooltip>
            </>
          ) : null}

          <NotificationMenu />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="ml-0.5 rounded-full transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
                aria-label="Open account menu"
              >
                <OwnerAvatar name={currentUser} size="md" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-[15rem]">
              <DropdownMenuLabel>{currentUser} · {roleLabel(membershipRole)}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {salesTools ? (
                <>
                  <DropdownMenuItem
                    onSelect={() => {
                      updateFilter("owner", currentUser);
                      setView("pipeline");
                    }}
                  >
                    <UserRound />
                    My open pipeline
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => exportCsv()}>
                    <Download />
                    Export {searchQuery ? "matching" : "all"} opportunities
                  </DropdownMenuItem>
                </>
              ) : null}
              <DropdownMenuItem onSelect={() => setView("settings")}>
                <Settings />
                Organization settings
              </DropdownMenuItem>
              {salesTools ? (
                <DropdownMenuItem
                  onSelect={() => window.dispatchEvent(new KeyboardEvent("keydown", {
                    key: "k",
                    ctrlKey: true,
                    bubbles: true,
                  }))}
                >
                  <Search />
                  Search workspace · Ctrl K
                </DropdownMenuItem>
              ) : null}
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
        </div>
      </div>

      <Sheet open={activityOpen} onOpenChange={setActivityOpen}>
        <SheetContent side="right" className="p-0">
          <SheetHeader className="border-b border-border pb-4 pr-12">
            <SheetTitle>Recent activity</SheetTitle>
            <SheetDescription>The latest logged updates across your deals.</SheetDescription>
          </SheetHeader>
          <div className="max-h-[calc(100vh-7rem)] overflow-y-auto p-3">
            {activities.slice(0, 16).length ? (
              <ol className="space-y-1">
                {activities.slice(0, 16).map((activity) => {
                  const { icon: Icon, className } = ACTIVITY_STYLES[activity.type];
                  return (
                    <li key={activity.id}>
                      <button
                        type="button"
                        className="flex w-full items-start gap-3 rounded-xl p-3 text-left transition-colors hover:bg-muted/70"
                        onClick={() => {
                          setActivityOpen(false);
                          if (activity.opportunityId) openOpportunity(activity.opportunityId);
                        }}
                      >
                        <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${className}`}>
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-medium leading-snug">{activity.text}</span>
                          <span className="mt-1 block text-2xs text-muted-foreground">{activity.time}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">No activity has been logged yet.</p>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <Dialog
        open={searchOpen}
        onOpenChange={(open) => {
          setSearchOpen(open);
          if (!open) setSearchQuery("");
        }}
      >
        <DialogContent className="max-h-[80vh] overflow-hidden p-0 sm:max-w-xl">
          <DialogTitle className="sr-only">Search SalesFlow</DialogTitle>
          <DialogDescription className="sr-only">Search pages, customers, and deals.</DialogDescription>
          <div className="border-b border-border p-4">
            <SearchField inputRef={searchInputRef} showShortcutHint />
          </div>
          <div className="max-h-[60vh] space-y-4 overflow-y-auto p-3">
            {query ? (
              <>
                {matchingPages.length ? (
                  <section>
                    <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Pages</p>
                    {matchingPages.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        className="flex w-full items-center rounded-xl px-3 py-2.5 text-left text-sm font-medium hover:bg-muted"
                        onClick={() => {
                          setView(item.view);
                          setSearchOpen(false);
                        }}
                      >
                        {item.label}
                      </button>
                    ))}
                  </section>
                ) : null}
                {matchingCustomers.length ? (
                  <section>
                    <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Customers</p>
                    {matchingCustomers.map((account) => (
                      <button
                        key={account.id}
                        type="button"
                        className="flex w-full items-center rounded-xl px-3 py-2.5 text-left text-sm font-medium hover:bg-muted"
                        onClick={() => {
                          setView("accounts");
                          setSearchOpen(false);
                        }}
                      >
                        {account.name}
                      </button>
                    ))}
                  </section>
                ) : null}
                {matchingDeals.length ? (
                  <section>
                    <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Deals</p>
                    {matchingDeals.map((opportunity) => (
                      <button
                        key={opportunity.id}
                        type="button"
                        className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-muted"
                        onClick={() => {
                          openOpportunity(opportunity.id);
                          setSearchOpen(false);
                        }}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{opportunity.company}</span>
                          <span className="block truncate text-xs text-muted-foreground">{opportunity.contact} · {opportunity.stage}</span>
                        </span>
                        <span className="shrink-0 text-xs font-semibold tabular text-muted-foreground">
                          {opportunity.owner}
                        </span>
                      </button>
                    ))}
                  </section>
                ) : null}
                {!matchingPages.length && !matchingCustomers.length && !matchingDeals.length ? (
                  <p className="px-3 py-6 text-center text-sm text-muted-foreground">No pages, customers, or deals match that search.</p>
                ) : null}
              </>
            ) : (
              <div className="px-3 py-5 text-center text-sm text-muted-foreground">
                Search pages, customers, and deals. Press <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-xs">Esc</kbd> to close.
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={logCallOpen} onOpenChange={setLogCallOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Log a call</DialogTitle>
            <DialogDescription>
              Choose the deal to log this call against. You can add the outcome and next step in the call record.
            </DialogDescription>
          </DialogHeader>
          {openOpportunities.length ? (
            <Select value={callOpportunityId} onValueChange={setCallOpportunityId}>
              <SelectTrigger aria-label="Choose a deal for this call">
                <SelectValue placeholder="Choose a deal" />
              </SelectTrigger>
              <SelectContent>
                {openOpportunities.map((opportunity) => (
                  <SelectItem key={opportunity.id} value={opportunity.id}>
                    {opportunity.company} · {opportunity.contact}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
              Add an open deal before logging a call.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setLogCallOpen(false)}>Cancel</Button>
            <Button
              type="button"
              disabled={!callOpportunityId || !openOpportunities.some((opportunity) => opportunity.id === callOpportunityId)}
              onClick={() => {
                openActivityLog(callOpportunityId);
                setLogCallOpen(false);
              }}
            >
              Open call log
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </header>
  );
}
