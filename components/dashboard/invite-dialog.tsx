"use client";

import * as React from "react";
import { Check, Copy, Link2 } from "lucide-react";

import { Button } from "@/components/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { callTeamRoute, TeamRouteError, type InviteResult } from "@/lib/team-api";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type InviteRole = "admin" | "finance" | "sales_rep" | "viewer";

const INVITE_ROLE_LABELS: Record<InviteRole, string> = {
  admin: "Admin",
  finance: "Finance",
  sales_rep: "Sales rep",
  viewer: "Finance viewer (Scale)",
};

interface InviteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  onInvited?: () => void;
}

function resolveShareUrl(result: InviteResult | null): string {
  if (!result) return "";
  if (result.acceptUrl) return result.acceptUrl;
  if (result.acceptPath && typeof window !== "undefined") {
    return `${window.location.origin}${result.acceptPath}`;
  }
  return "";
}

export function InviteDialog({ open, onOpenChange, organizationId, onInvited }: InviteDialogProps) {
  const [email, setEmail] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [role, setRole] = React.useState<InviteRole>("sales_rep");
  const [personalTarget, setPersonalTarget] = React.useState("");
  const [targetPeriod, setTargetPeriod] = React.useState("monthly");
  const [error, setError] = React.useState<string | null>(null);
  const [existingInviteId, setExistingInviteId] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [result, setResult] = React.useState<InviteResult | null>(null);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setEmail("");
    setFullName("");
    setRole("sales_rep");
    setPersonalTarget("");
    setTargetPeriod("monthly");
    setError(null);
    setExistingInviteId(null);
    setPending(false);
    setResult(null);
    setCopied(false);
  }, [open]);

  const submitInvite = async (skipEmail: boolean) => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    const target = Number(personalTarget.replace(/[^0-9.]/g, ""));
    if (personalTarget.trim() && (!Number.isFinite(target) || target < 0)) {
      setError("Enter a target of 0 or more.");
      return;
    }

    setPending(true);
    setError(null);
    setExistingInviteId(null);
    try {
      const invite = await callTeamRoute<InviteResult>("/api/team/invite", {
        organizationId,
        email: normalizedEmail,
        fullName: fullName.trim(),
        role,
        personalTarget: role === "sales_rep" ? target || 0 : 0,
        targetPeriod,
        skipEmail,
      });
      setResult(invite);
      onInvited?.();
    } catch (caught) {
      if (caught instanceof TeamRouteError && caught.code === "PENDING_EXISTS" && caught.invitationId) {
        setExistingInviteId(caught.invitationId);
      }
      const errorMsg = caught instanceof Error ? caught.message : "The invitation could not be sent.";
      setError(errorMsg);
    } finally {
      setPending(false);
    }
  };

  const handleGenerateExistingLink = async () => {
    if (!existingInviteId) return;
    setPending(true);
    setError(null);
    try {
      const invite = await callTeamRoute<InviteResult>("/api/team/resend", {
        organizationId,
        invitationId: existingInviteId,
        skipEmail: true,
      });
      setResult(invite);
      setExistingInviteId(null);
      onInvited?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not generate a shareable link.");
    } finally {
      setPending(false);
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitInvite(false);
  };

  const shareUrl = resolveShareUrl(result);

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy the link. Select it and copy manually.");
    }
  };

  const invitedEmail = email.trim().toLowerCase();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        {result ? (
          <>
            <DialogHeader>
              <DialogTitle>Invitation link ready</DialogTitle>
              <DialogDescription>
                An invitation for <span className="font-medium text-foreground">{invitedEmail}</span>{" "}
                {result.emailSent
                  ? "has been emailed. You can also share this direct link."
                  : "was created. Copy and share the link below directly with your teammate."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                The member account is created when the invitee opens this link, signs up or signs in, and accepts.
                They will appear in Members after acceptance. This link expires in 3 hours.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="invite-link">Shareable invitation link</Label>
                <div className="flex gap-2">
                  <Input id="invite-link" readOnly value={shareUrl} className="text-xs" />
                  <Button type="button" variant="outline" onClick={handleCopy} aria-label="Copy invitation link">
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    <span className="hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
                  </Button>
                </div>
              </div>
              {result.warning ? (
                <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs text-warning">
                  {result.warning}
                </p>
              ) : null}
              {error ? (
                <p role="alert" className="text-xs font-medium on-danger">
                  {error}
                </p>
              ) : null}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setResult(null);
                  setEmail("");
                  setFullName("");
                  setRole("sales_rep");
                  setPersonalTarget("");
                  setError(null);
                  setCopied(false);
                }}
              >
                Invite another
              </Button>
              <Button type="button" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>Invite a team member</DialogTitle>
              <DialogDescription>
                Choose the role. Only a sales rep needs a personal target.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="invite-email">Work email</Label>
                <Input
                  id="invite-email"
                  type="email"
                  required
                  autoComplete="off"
                  placeholder="teammate@company.com"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setError(null);
                    setExistingInviteId(null);
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-name">Full name (optional)</Label>
                <Input
                  id="invite-name"
                  autoComplete="name"
                  placeholder="Alex Morgan"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-role">Role</Label>
                <Select value={role} onValueChange={(value) => setRole(value as InviteRole)}>
                  <SelectTrigger id="invite-role" aria-label="Role for the invited member">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(INVITE_ROLE_LABELS) as InviteRole[]).map((value) => (
                      <SelectItem key={value} value={value}>
                        {INVITE_ROLE_LABELS[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {role === "sales_rep" ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-target">Personal target</Label>
                  <Input
                    id="invite-target"
                    inputMode="numeric"
                    placeholder="0"
                    value={personalTarget}
                    onChange={(event) => {
                      setPersonalTarget(event.target.value);
                      setError(null);
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="invite-period">Target period</Label>
                  <Select value={targetPeriod} onValueChange={setTargetPeriod}>
                    <SelectTrigger id="invite-period" aria-label="Target period">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="monthly">Monthly</SelectItem>
                      <SelectItem value="quarterly">Quarterly</SelectItem>
                      <SelectItem value="annual">Annual</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div> : null}
              {error ? (
                <div role="alert" className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
                  <p className="text-xs font-medium text-destructive">{error}</p>
                  {existingInviteId ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      onClick={() => void handleGenerateExistingLink()}
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      Generate shareable link instead
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={() => void submitInvite(true)}
              >
                <Link2 className="h-4 w-4" />
                Generate link only
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Sending..." : "Send invitation"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
