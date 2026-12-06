"use client";

import * as React from "react";
import {
  Building2,
  CircleCheck,
  Clock3,
  Download,
  Grid2X2,
  List,
  Mail,
  Phone,
  Plus,
  Star,
  TriangleAlert,
} from "lucide-react";

import { EmptyState } from "@/components/dashboard/empty-state";
import { EmailComposerAction } from "@/components/dashboard/email-composer-action";
import { useAuth } from "@/components/auth/auth-provider";
import { OwnerAvatar } from "@/components/dashboard/owner-avatar";
import { PageHeader } from "@/components/dashboard/page-header";
import { usePipeline } from "@/components/dashboard/pipeline-provider";
import { StageBadge } from "@/components/dashboard/stage-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { favoriteChangeEventName, readFavoriteIds, toggleFavoriteId } from "@/lib/favorites";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AccountRecord, AccountSummary, ContactRecord } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";

const HEALTH_META: Record<
  AccountSummary["health"],
  { label: string; variant: "success" | "warning" | "danger"; icon: typeof CircleCheck }
> = {
  healthy: { label: "Healthy", variant: "success", icon: CircleCheck },
  attention: { label: "Needs attention", variant: "warning", icon: Clock3 },
  "at-risk": { label: "At risk", variant: "danger", icon: TriangleAlert },
};

/** A real account record merged with its (optional) legacy deal rollup. */
interface AccountEntry {
  key: string;
  name: string;
  record: AccountRecord | null;
  summary: AccountSummary | null;
  contacts: ContactRecord[];
}

function latestContactDate(entry: AccountEntry) {
  return [entry.record?.lastContactedAt, ...entry.contacts.map((contact) => contact.lastContactedAt)]
    .filter((value): value is string => Boolean(value))
    .sort()
    .slice(-1)[0] ?? "";
}

function downloadCustomerCsv(entries: AccountEntry[]) {
  const rows = [
    ["Customer", "Industry", "Website", "Primary contact", "Email", "Open pipeline", "Won revenue", "Last contacted"],
    ...entries.map((entry) => [
      entry.name,
      entry.record?.industry ?? "",
      entry.record?.website ?? "",
      entry.contacts[0]?.fullName ?? entry.summary?.contact ?? "",
      entry.contacts[0]?.email ?? "",
      entry.summary?.openValue ?? 0,
      entry.summary?.wonValue ?? 0,
      latestContactDate(entry),
    ]),
  ];
  const csv = rows.map((row) => row.map((value) => {
  const text = String(value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
  }).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "salesflow-customers.csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function ContactEditor({
  contact,
  onClose,
}: {
  contact: ContactRecord | null;
  onClose: () => void;
}) {
  const { updateContact } = usePipeline();
  const [draft, setDraft] = React.useState({
    fullName: contact?.fullName ?? "",
    title: contact?.title ?? "",
    email: contact?.email ?? "",
    phone: contact?.phone ?? "",
  });
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    setDraft({
      fullName: contact?.fullName ?? "",
      title: contact?.title ?? "",
      email: contact?.email ?? "",
      phone: contact?.phone ?? "",
    });
  }, [contact]);

  if (!contact) return null;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit contact</DialogTitle>
          <DialogDescription>
            Changes apply to this contact record everywhere — deals that reference it stay intact.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="contact-name">Full name</Label>
            <Input
              id="contact-name"
              value={draft.fullName}
              onChange={(event) => setDraft((current) => ({ ...current, fullName: event.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contact-title">Title</Label>
            <Input
              id="contact-title"
              value={draft.title}
              onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
              placeholder="Procurement manager"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contact-email">Email</Label>
            <Input
              id="contact-email"
              type="email"
              value={draft.email}
              onChange={(event) => setDraft((current) => ({ ...current, email: event.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contact-phone">Phone</Label>
            <Input
              id="contact-phone"
              type="tel"
              value={draft.phone}
              onChange={(event) => setDraft((current) => ({ ...current, phone: event.target.value }))}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={saving || !draft.fullName.trim()}
            onClick={async () => {
              setSaving(true);
              const saved = await updateContact(contact.id, {
                fullName: draft.fullName.trim(),
                title: draft.title.trim() || undefined,
                email: draft.email.trim() || undefined,
                phone: draft.phone.trim() || undefined,
              });
              setSaving(false);
              if (saved) onClose();
            }}
          >
            {saving ? "Saving..." : "Save contact"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


function AccountCard({
  entry,
  onEditContact,
}: {
  entry: AccountEntry;
  onEditContact: (contact: ContactRecord) => void;
}) {
  const { openOpportunity, openActivityLog, openCreateDialog, setView, setSearchQuery, currency } = usePipeline();
  const { organizationId } = useAuth();
  const [favoriteIds, setFavoriteIds] = React.useState<string[]>([]);
  const summary = entry.summary;
  const health = HEALTH_META[summary?.health ?? "healthy"];
  const HealthIcon = health.icon;
  const lastContactedAt = [entry.record?.lastContactedAt, ...entry.contacts.map((contact) => contact.lastContactedAt)]
    .filter((value): value is string => Boolean(value))
    .sort()
    .slice(-1)[0];
  const favoriteKey = entry.record?.id ?? entry.key;
  const isFavorite = favoriteIds.includes(favoriteKey);
  const daysSinceContact = lastContactedAt
    ? Math.max(Math.floor((Date.now() - new Date(lastContactedAt).getTime()) / 86_400_000), 0)
    : null;
  const recencyWidth = daysSinceContact === null ? 0 : Math.max(100 - Math.min(daysSinceContact * 4, 100), 5);

  React.useEffect(() => {
    const refreshFavorites = () => setFavoriteIds(readFavoriteIds());
    refreshFavorites();
    window.addEventListener(favoriteChangeEventName(), refreshFavorites);
    return () => window.removeEventListener(favoriteChangeEventName(), refreshFavorites);
  }, []);

  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
            aria-hidden="true"
          >
            <Building2 className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold">{entry.name}</h3>
            <p className="truncate text-2xs text-muted-foreground">
              {entry.record?.website || (summary ? `Owner · ${summary.owner}` : "Company record")}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-primary"
            aria-label={isFavorite ? `Remove ${entry.name} from favorites` : `Add ${entry.name} to favorites`}
            aria-pressed={isFavorite}
            onClick={() => setFavoriteIds(toggleFavoriteId(favoriteKey))}
          >
            <Star className={`h-4 w-4 ${isFavorite ? "fill-current text-primary" : ""}`} />
          </button>
          <Badge variant={health.variant}>
            <HealthIcon className="h-3 w-3" aria-hidden="true" />
            {health.label}
          </Badge>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            Open value
          </p>
          <p className="mt-0.5 text-sm font-semibold tabular">
            {formatCurrency(summary?.openValue ?? 0, currency)}
          </p>
        </div>
        <div>
          <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            Won value
          </p>
          <p className="mt-0.5 text-sm font-semibold tabular on-success">
            {formatCurrency(summary?.wonValue ?? 0, currency)}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-2">
        {summary ? <StageBadge stage={summary.primaryStage} /> : null}
        <span className="text-2xs text-muted-foreground">
          {summary
            ? `${summary.opportunityCount} ${summary.opportunityCount === 1 ? "deal" : "deals"}`
            : "No deals yet"}
        </span>
      </div>

      <div className="mt-3 space-y-1.5">
        <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">Contacts</p>
        {entry.contacts.length ? (
          <ul className="space-y-1">
            {entry.contacts.map((contact) => (
              <li key={contact.id} className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
                  <span className="truncate">{contact.fullName}</span>
                  {contact.email ? <Mail className="h-3 w-3 shrink-0" aria-hidden="true" /> : null}
                  {contact.phone ? <Phone className="h-3 w-3 shrink-0" aria-hidden="true" /> : null}
                </span>
                <button
                  type="button"
                  onClick={() => onEditContact(contact)}
                  className="shrink-0 text-2xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  Edit
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-2xs text-muted-foreground">
            {summary ? summary.contact : "Add a deal to attach contacts."}
          </p>
        )}
      </div>

      {organizationId ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <EmailComposerAction
            organizationId={organizationId}
            initialTo={entry.contacts.find((contact) => contact.email)?.email ?? ""}
            initialSubject={`Following up with ${entry.name}`}
            accountId={entry.record?.id}
            contactId={entry.contacts.find((contact) => contact.email)?.id}
            opportunityId={summary?.opportunityId}
            label="Email customer"
          />
          {summary ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openActivityLog(summary.opportunityId)}
            >
              <Phone className="h-3.5 w-3.5" /> Log call
            </Button>
          ) : null}
        </div>
      ) : null}
      <p className="mt-2 text-2xs text-muted-foreground">
        Last contacted {lastContactedAt ? new Date(lastContactedAt).toLocaleDateString() : "not yet"}
      </p>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={
          daysSinceContact === null
            ? "Customer has not been contacted"
            : `Last contacted ${daysSinceContact} ${daysSinceContact === 1 ? "day" : "days"} ago`
        }
      >
        <div
          className={`h-full rounded-full ${daysSinceContact !== null && daysSinceContact > 30 ? "bg-warning" : "bg-primary"}`}
          style={{ width: `${recencyWidth}%` }}
        />
      </div>

      {summary ? (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <span className="flex min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
            <OwnerAvatar name={summary.owner} size="sm" className="h-5 w-5 shrink-0 text-[9px]" />
            <span className="truncate">Last activity {summary.lastActivity.toLowerCase()}</span>
          </span>
          <div className="flex flex-wrap items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-2xs"
              onClick={openCreateDialog}
            >
              New deal
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-2xs"
              onClick={() => {
                setSearchQuery(entry.name);
                setView("pipeline");
              }}
            >
              Open pipeline
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-2xs"
              onClick={() => openOpportunity(summary.opportunityId)}
            >
              View deal
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}

export function AccountsView() {
  const {
    accounts,
    accountRecords,
    contactRecords,
    searchQuery,
    isLoading,
    loadError,
    recordsLoadError,
    openOpportunity,
    openCreateDialog,
    openImportDialog,
    saveAccount,
    currency,
  } = usePipeline();
  const [editingContact, setEditingContact] = React.useState<ContactRecord | null>(null);
  const [newCustomerOpen, setNewCustomerOpen] = React.useState(false);
  const [newCustomerName, setNewCustomerName] = React.useState("");
  const [savingCustomer, setSavingCustomer] = React.useState(false);
  const [displayMode, setDisplayMode] = React.useState<"grid" | "table">("grid");
  const [selectedSegment, setSelectedSegment] = React.useState("all");

  React.useEffect(() => {
    const openNewCustomer = () => setNewCustomerOpen(true);
    window.addEventListener("salesflow:open-customer", openNewCustomer);
    return () => window.removeEventListener("salesflow:open-customer", openNewCustomer);
  }, []);

  const createCustomer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingCustomer(true);
    const saved = await saveAccount(newCustomerName);
    setSavingCustomer(false);
    if (saved) {
      setNewCustomerName("");
      setNewCustomerOpen(false);
    }
  };

  const entries = React.useMemo<AccountEntry[]>(() => {
    const byKey = new Map<string, AccountEntry>();
    for (const record of accountRecords) {
      const key = record.name.trim().toLowerCase();
      byKey.set(key, {
        key,
        name: record.name,
        record,
        summary: null,
        contacts: contactRecords.filter((contact) => contact.accountId === record.id),
      });
    }
    for (const summary of accounts) {
      const key = summary.company.trim().toLowerCase();
      const existing = byKey.get(key);
      if (existing) {
        existing.summary = summary;
      } else {
        byKey.set(key, { key, name: summary.company, record: null, summary, contacts: [] });
      }
    }
    return [...byKey.values()].sort(
      (a, b) =>
        (b.summary?.openValue ?? 0) +
        (b.summary?.wonValue ?? 0) -
        ((a.summary?.openValue ?? 0) + (a.summary?.wonValue ?? 0)),
    );
  }, [accountRecords, accounts, contactRecords]);

  const segments = React.useMemo(
    () => [...new Set(entries.map((entry) => entry.record?.industry).filter((industry): industry is string => Boolean(industry)))].sort(),
    [entries],
  );

  const filtered = React.useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      const matchesSearch =
        !term ||
        [entry.name, entry.summary?.owner ?? "", entry.summary?.contact ?? ""].some((field) =>
          field.toLowerCase().includes(term),
        );
      const matchesSegment =
        selectedSegment === "all" || entry.record?.industry === selectedSegment;
      return matchesSearch && matchesSegment;
    }).sort((a, b) => latestContactDate(b).localeCompare(latestContactDate(a)));
  }, [entries, searchQuery, selectedSegment]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Customers"
          description="Reusable company and contact records linked to your deals."
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-56 animate-pulse rounded-xl border border-border bg-card" />
          ))}
        </div>
      </div>
    );
  }

  if (loadError || recordsLoadError) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Customers"
          description="Reusable company and contact records linked to your deals."
        />
        <Card>
          <EmptyState
            title="Accounts could not load"
            description={recordsLoadError ?? loadError ?? "Try reloading the workspace."}
            actionLabel="Reload"
            onAction={() => window.location.reload()}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        description="Company and contact records you can reuse across deals. Legacy deals without records still appear here."
      >
        <Button className="h-9" onClick={() => setNewCustomerOpen(true)}>
          <Plus className="h-4 w-4" /> New customer
        </Button>
      </PageHeader>

      {entries.length ? (
        <div className="flex flex-col gap-3 rounded-[22px] border border-border/70 bg-card/55 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="customer-segment" className="text-xs font-medium text-muted-foreground">Segment</label>
            <select
              id="customer-segment"
              value={selectedSegment}
              onChange={(event) => setSelectedSegment(event.target.value)}
              className="h-9 rounded-lg border border-border bg-card px-3 text-xs"
            >
              <option value="all">All customers</option>
              {segments.map((segment) => <option key={segment} value={segment}>{segment}</option>)}
            </select>
            <span className="text-xs text-muted-foreground">Sorted by last contacted</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => downloadCustomerCsv(filtered)}
            >
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            <div className="flex items-center rounded-full bg-muted/75 p-1" aria-label="Customer display mode">
              <button
                type="button"
                aria-label="Grid view"
                aria-pressed={displayMode === "grid"}
                onClick={() => setDisplayMode("grid")}
                className={`flex h-7 w-8 items-center justify-center rounded-full ${displayMode === "grid" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                <Grid2X2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Table view"
                aria-pressed={displayMode === "table"}
                onClick={() => setDisplayMode("table")}
                className={`flex h-7 w-8 items-center justify-center rounded-full ${displayMode === "table" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                <List className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {entries.length === 0 ? (
        <Card>
          <EmptyState
            icon={Plus}
            title="No accounts yet"
            description="Accounts and contacts are created automatically when you add a deal, import a CSV, or type a company name that does not exist yet."
            actionLabel="Add a deal"
            onAction={openCreateDialog}
            secondaryActionLabel="Import CSV"
            onSecondaryAction={openImportDialog}
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            title="No accounts found"
            description="No company matches your current search. Clear the search to see the full account list."
          />
        </Card>
      ) : displayMode === "grid" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((entry) => (
            <AccountCard key={entry.key} entry={entry} onEditContact={setEditingContact} />
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[22px] border border-border/80 bg-card/90 shadow-card">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="border-b border-border bg-muted/35 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-5 py-3 font-semibold">Customer</th>
                <th className="px-5 py-3 font-semibold">Segment</th>
                <th className="px-5 py-3 font-semibold">Primary contact</th>
                <th className="px-5 py-3 text-right font-semibold">Open pipeline</th>
                <th className="px-5 py-3 font-semibold">Last contacted</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filtered.map((entry) => (
                <tr key={entry.key} className="hover:bg-muted/30">
                  <td className="px-5 py-3.5 font-semibold">{entry.name}</td>
                  <td className="px-5 py-3.5 text-muted-foreground">{entry.record?.industry ?? "—"}</td>
                  <td className="px-5 py-3.5 text-muted-foreground">{entry.contacts[0]?.fullName ?? entry.summary?.contact ?? "—"}</td>
                  <td className="px-5 py-3.5 text-right font-semibold tabular">{formatCurrency(entry.summary?.openValue ?? 0, currency)}</td>
                  <td className="px-5 py-3.5 text-muted-foreground">
                    {latestContactDate(entry) ? new Date(latestContactDate(entry)).toLocaleDateString() : "Not yet"}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {entry.summary ? (
                      <Button variant="ghost" size="sm" onClick={() => {
                        if (entry.summary) openOpportunity(entry.summary.opportunityId);
                      }}>
                        View deal
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ContactEditor contact={editingContact} onClose={() => setEditingContact(null)} />
      <Dialog
        open={newCustomerOpen}
        onOpenChange={(open) => {
          setNewCustomerOpen(open);
          if (!open) setNewCustomerName("");
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New customer</DialogTitle>
            <DialogDescription>
              Add a company record now. Contacts and deals can be linked whenever you are ready.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={createCustomer} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-customer-name">Company name</Label>
              <Input
                id="new-customer-name"
                value={newCustomerName}
                onChange={(event) => setNewCustomerName(event.target.value)}
                maxLength={160}
                autoFocus
                required
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setNewCustomerOpen(false)}
                disabled={savingCustomer}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingCustomer || !newCustomerName.trim()}>
                {savingCustomer ? "Saving..." : "Create customer"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
