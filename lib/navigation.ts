/**
 * Who sees which dashboard view. The topbar, the sidebar and the pipeline
 * provider all read this one list, so the rules cannot drift apart.
 */
import type { DashboardView } from "@/lib/types";

export interface NavView {
  key: DashboardView;
  label: string;
}

const SALES_WORKSPACE: NavView[] = [
  { key: "overview", label: "Overview" },
  { key: "pipeline", label: "Pipeline" },
  { key: "accounts", label: "Customers" },
  { key: "activities", label: "Activity feed" },
  { key: "forecast", label: "Growth" },
];

const MANAGER_WORKSPACE: NavView[] = [
  { key: "churn", label: "Churn" },
  { key: "reports", label: "Reports" },
];

const MANAGER_MANAGEMENT: NavView[] = [
  { key: "invoices", label: "Invoices" },
  { key: "team", label: "Team" },
  { key: "approvals", label: "Approvals" },
  { key: "audit", label: "Audit log" },
];

const SCHEDULE_VIEW: NavView = { key: "tasks", label: "Schedule" };
const SETTINGS_VIEW: NavView = { key: "settings", label: "Settings" };

export function isManagerRole(role: string | null): boolean {
  return role === "owner" || role === "admin";
}

/** The finance team works from one place: invoices and the money on them. */
export function navSectionsForRole(
  role: string | null,
): { label: string; items: NavView[] }[] {
  if (role === "finance") {
    return [
      { label: "Finance", items: [{ key: "invoices", label: "Invoices" }] },
      { label: "Account", items: [SETTINGS_VIEW] },
    ];
  }
  if (role === "viewer") {
    return [
      { label: "Finance", items: [{ key: "invoices", label: "Invoices" }] },
      { label: "Reports", items: [{ key: "churn", label: "Churn" }] },
    ];
  }

  const manager = isManagerRole(role);
  return [
    {
      label: "Workspace",
      items: manager ? [...SALES_WORKSPACE, ...MANAGER_WORKSPACE] : SALES_WORKSPACE,
    },
    {
      label: "Management",
      items: [SCHEDULE_VIEW, ...(manager ? MANAGER_MANAGEMENT : []), SETTINGS_VIEW],
    },
  ];
}

export function allowedViewsForRole(role: string | null): DashboardView[] {
  return navSectionsForRole(role).flatMap((section) => section.items.map((item) => item.key));
}

export function canAccessView(role: string | null, view: DashboardView): boolean {
  return allowedViewsForRole(role).includes(view);
}
