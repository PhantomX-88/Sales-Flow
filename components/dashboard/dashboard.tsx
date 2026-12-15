"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { useAuth } from "@/components/auth/auth-provider";
import { AccountsView } from "@/components/dashboard/accounts-view";
import { ActivitiesView } from "@/components/dashboard/activities-view";
import { ApprovalsView } from "@/components/dashboard/approvals-view";
import { AuditView } from "@/components/dashboard/audit-view";
import { ForecastView } from "@/components/dashboard/forecast-view";
import { ChurnView } from "@/components/dashboard/churn-view";
import { DailyFxModal } from "@/components/dashboard/daily-fx-modal";
import { ImportDialog } from "@/components/dashboard/import-dialog";
import { InvoicesView } from "@/components/dashboard/invoices-view";
import { OpportunityDetailDrawer } from "@/components/dashboard/opportunity-detail-drawer";
import { OpportunityFormDialog } from "@/components/dashboard/opportunity-form-dialog";
import { OverviewView } from "@/components/dashboard/overview-view";
import { PipelineView } from "@/components/dashboard/pipeline-view";
import { ReportsView } from "@/components/dashboard/reports-view";
import { PipelineProvider, usePipeline } from "@/components/dashboard/pipeline-provider";
import { SettingsView } from "@/components/dashboard/settings-view";
import { SIDEBAR_WIDTH, Sidebar, SidebarContent } from "@/components/dashboard/sidebar";
import { TasksView } from "@/components/dashboard/tasks-view";
import { TeamView } from "@/components/dashboard/team-view";
import { Topbar } from "@/components/dashboard/topbar";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getAuthenticatedDestination } from "@/lib/auth-routing";

type SettingsTab = "profile" | "email" | "approval";

function ViewRouter({ initialSettingsTab }: { initialSettingsTab?: SettingsTab }) {
  const { view } = usePipeline();

  switch (view) {
    case "pipeline":
      return <PipelineView />;
    case "accounts":
      return <AccountsView />;
    case "activities":
      return <ActivitiesView />;
    case "forecast":
      return <ForecastView />;
    case "tasks":
      return <TasksView />;
    case "team":
      return <TeamView />;
    case "approvals":
      return <ApprovalsView />;
    case "invoices":
      return <InvoicesView />;
    case "churn":
      return <ChurnView />;
    case "reports":
      return <ReportsView />;
    case "audit":
      return <AuditView />;
    case "settings":
      return <SettingsView initialTab={initialSettingsTab} />;
    case "overview":
    default:
      return <OverviewView />;
  }
}

function DashboardShell({
  initialView,
  initialSettingsTab,
}: {
  initialView?: "overview" | "settings";
  initialSettingsTab?: SettingsTab;
}) {
  const {
    view,
    setView,
    isCreateOpen,
    closeCreateDialog,
    isImportOpen,
    openImportDialog,
    closeImportDialog,
    editingOpportunity,
    closeEditDialog,
  } = usePipeline();
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);

  React.useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [view]);

  React.useEffect(() => {
    if (initialView) setView(initialView);
  }, [initialView, setView]);

  React.useEffect(() => {
    setMobileNavOpen(false);
  }, [view]);

  const handleNavigate = React.useCallback(
    (next: typeof view) => {
      setView(next);
      setMobileNavOpen(false);
    },
    [setView],
  );

  return (
    <div className="dashboard-canvas min-h-screen bg-background">
      <a
        href="#dashboard-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      <Sidebar activeView={view} onNavigate={handleNavigate} />

      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-[272px] max-w-[86vw] p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SidebarContent activeView={view} onNavigate={handleNavigate} />
        </SheetContent>
      </Sheet>

      <div className="lg:pl-[76px]" data-sidebar-width={SIDEBAR_WIDTH}>
        <Topbar onOpenMobileNav={() => setMobileNavOpen(true)} />
        <main
          id="dashboard-main"
          className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8"
        >
          <ViewRouter initialSettingsTab={initialSettingsTab} />
        </main>
      </div>

      <OpportunityFormDialog open={isCreateOpen} onOpenChange={(open) => !open && closeCreateDialog()} />
      <OpportunityFormDialog
        open={Boolean(editingOpportunity)}
        onOpenChange={(open) => !open && closeEditDialog()}
        opportunity={editingOpportunity}
      />
      <ImportDialog
        open={isImportOpen}
        onOpenChange={(open) => (open ? openImportDialog() : closeImportDialog())}
      />
      <OpportunityDetailDrawer />
      <DailyFxModal />
    </div>
  );
}

export function Dashboard({
  initialView,
  initialSettingsTab,
}: {
  initialView?: "overview" | "settings";
  initialSettingsTab?: SettingsTab;
} = {}) {
  return (
    <TooltipProvider delayDuration={200} skipDelayDuration={300}>
      <PipelineProvider>
        <DashboardShell initialView={initialView} initialSettingsTab={initialSettingsTab} />
      </PipelineProvider>
    </TooltipProvider>
  );
}

export function DashboardRoute({
  initialView,
  initialSettingsTab,
}: {
  initialView?: "overview" | "settings";
  initialSettingsTab?: SettingsTab;
}) {
  const router = useRouter();
  const { isAuthenticated, isReady, isOrganizationResolved, organizationId } = useAuth();
  const authenticatedDestination = getAuthenticatedDestination({
    isAuthenticated,
    isOrganizationResolved,
    organizationId,
  });

  React.useEffect(() => {
    if (isReady && !isAuthenticated) router.replace("/");
    if (isReady && authenticatedDestination === "/onboarding") router.replace("/onboarding");
  }, [authenticatedDestination, isAuthenticated, isReady, router]);

  if (!isReady || !isAuthenticated || !isOrganizationResolved || !organizationId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading workspace…
      </div>
    );
  }
  return <Dashboard initialView={initialView} initialSettingsTab={initialSettingsTab} />;
}
