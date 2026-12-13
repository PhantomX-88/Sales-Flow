"use client";

import * as React from "react";
import { History, ShieldCheck } from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { EmptyState } from "@/components/dashboard/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { usePipeline } from "@/components/dashboard/pipeline-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getSupabaseClient } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface AuditRow {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  actorId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

const ACTION_LABELS: Record<string, string> = {
  "member.role_changed": "Role changed",
  "member.deactivated": "Member deactivated",
  "member.reactivated": "Member reactivated",
  "invitation.accepted": "Invitation accepted",
  "payment.voided": "Payment voided",
  "organization.payment_terms_changed": "Default terms changed",
  "organization.created": "Workspace created",
  "organization.updated": "Workspace updated",
  "opportunity.reassigned": "Deal reassigned",
  "opportunity.bulk_reassigned": "Deals reassigned",
  "opportunity.deletion_requested": "Deletion requested",
  "opportunity.deletion_approved": "Deletion approved",
  "opportunity.deletion_rejected": "Deletion rejected",
  "opportunity.soft_deleted": "Deal deleted",
  "opportunity.restored": "Deal restored",
  "opportunity.purged": "Deal purged",
};

const FILTERS = [
  { key: "all", label: "All" },
  { key: "member.", label: "Team" },
  { key: "payment.", label: "Payments" },
  { key: "opportunity.", label: "Deals" },
  { key: "invitation.", label: "Invitations" },
  { key: "organization.", label: "Workspace" },
];

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  finance: "Finance",
  sales_rep: "Sales rep",
  sales_manager: "Sales manager",
  viewer: "Viewer",
};

function roleLabel(value: unknown): string {
  const key = typeof value === "string" ? value : "";
  return ROLE_LABELS[key] ?? key ?? "";
}

/** A short, readable line from the audit metadata; never raw JSON when we know the action. */
function describe(row: AuditRow): string {
  const meta = row.metadata ?? {};
  switch (row.action) {
    case "member.role_changed":
      return `${roleLabel(meta.from)} → ${roleLabel(meta.to)}`;
    case "member.deactivated":
    case "member.reactivated":
      return roleLabel(meta.role);
    case "payment.voided": {
      const amount = Number(meta.amount ?? 0);
      const reason = typeof meta.reason === "string" ? meta.reason : "";
      return `${meta.invoice_number ?? "Invoice"} · ${amount} voided${reason ? ` · ${reason}` : ""}`;
    }
    case "organization.payment_terms_changed":
      return `${meta.terms ?? ""}${Number(meta.installments ?? 0) > 1 ? ` · ${meta.installments} installments` : ""}`;
    case "invitation.accepted":
      return typeof meta.email === "string" ? meta.email : "Invitation";
    default: {
      const entries = Object.entries(meta).filter(([, value]) => value != null && value !== "");
      return entries
        .slice(0, 2)
        .map(([key, value]) => `${key.replace(/_/g, " ")}: ${String(value)}`)
        .join(" · ");
    }
  }
}

function toneOf(action: string): "secondary" | "warning" | "danger" | "success" {
  if (action === "payment.voided" || action.includes("deleted") || action.includes("rejected")) return "danger";
  if (action.includes("role_changed") || action.includes("terms_changed") || action.includes("deletion_requested")) {
    return "warning";
  }
  if (action.includes("restored") || action.includes("accepted") || action.includes("reactivated")) return "success";
  return "secondary";
}

function formatWhen(iso: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function AuditView() {
  const { organizationId, membershipRole } = useAuth();
  const { owners } = usePipeline();
  const [rows, setRows] = React.useState<AuditRow[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [filter, setFilter] = React.useState("all");

  const canView = membershipRole === "owner" || membershipRole === "admin";

  const nameById = React.useMemo(
    () => new Map(owners.map((owner) => [owner.id, owner.name])),
    [owners],
  );

  const load = React.useCallback(async () => {
    if (!organizationId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const { data, error: queryError } = await getSupabaseClient()
      .from("audit_log")
      .select("id, action, entity, entity_id, actor_id, metadata, created_at, organization_id")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(300);

    if (queryError) {
      setError(queryError.message);
    } else {
      setError("");
      setRows(
        ((data ?? []) as Record<string, unknown>[]).map((row) => ({
          id: String(row.id),
          action: String(row.action ?? ""),
          entity: String(row.entity ?? ""),
          entityId: row.entity_id ? String(row.entity_id) : null,
          actorId: row.actor_id ? String(row.actor_id) : null,
          metadata: (row.metadata ?? {}) as Record<string, unknown>,
          createdAt: String(row.created_at ?? ""),
        })),
      );
    }
    setIsLoading(false);
  }, [organizationId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    const refresh = () => void load();
    window.addEventListener("salesflow:data-changed", refresh);
    return () => window.removeEventListener("salesflow:data-changed", refresh);
  }, [load]);

  if (!canView) {
    return (
      <EmptyState
        title="Manager access required"
        description="Only the owner and admins can read the audit log."
        icon={ShieldCheck}
      />
    );
  }

  const visible =
    filter === "all" ? rows : rows.filter((row) => row.action.startsWith(filter) || row.entity.startsWith(filter.replace(".", "")));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit log"
        description="Every role change, payment void and deal action in one list. Newest first. This list cannot be edited."
      />

      <div className="flex flex-wrap items-center gap-1.5">
        {FILTERS.map((entry) => (
          <Button
            key={entry.key}
            size="sm"
            variant={filter === entry.key ? "default" : "outline"}
            onClick={() => setFilter(entry.key)}
          >
            {entry.label}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onClick={() => void load()} disabled={isLoading}>
          Refresh
        </Button>
      </div>

      {error ? (
        <Card className="p-4 text-sm text-destructive">
          The audit log could not load: {error}. Apply the finance database patch, then reload.
        </Card>
      ) : null}

      {isLoading ? (
        <Card className="p-6 text-sm text-muted-foreground">Loading the audit log…</Card>
      ) : visible.length === 0 ? (
        <Card>
          <EmptyState
            icon={History}
            title="No entries yet"
            description="Role changes, payments and deal actions appear here as the team works."
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-border">
            {visible.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start gap-3 px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    {ACTION_LABELS[row.action] ?? row.action}
                    <Badge variant={toneOf(row.action)}>{row.entity}</Badge>
                  </p>
                  <p className={cn("mt-1 text-xs", "text-muted-foreground")}>{describe(row)}</p>
                </div>
                <div className="text-right text-2xs text-muted-foreground">
                  <p className="font-medium text-foreground">
                    {row.actorId ? nameById.get(row.actorId) ?? "Former member" : "System"}
                  </p>
                  <p className="tabular">{formatWhen(row.createdAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
