"use client";

import * as React from "react";
import Link from "next/link";
import { Mail, Paperclip, X } from "lucide-react";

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
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/use-toast";
import { getSupabaseClient } from "@/lib/supabase";

const MAX_FILES = 10;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const fieldClass = "h-10 w-full rounded-lg border border-input bg-card px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

export function EmailComposerAction({
  organizationId,
  initialTo = "",
  initialSubject = "",
  opportunityId,
  accountId,
  contactId,
  label = "Send email",
  compact = false,
}: {
  organizationId: string;
  initialTo?: string;
  initialSubject?: string;
  opportunityId?: string;
  accountId?: string;
  contactId?: string;
  label?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [needsConfiguration, setNeedsConfiguration] = React.useState(false);
  const [to, setTo] = React.useState(initialTo);
  const [cc, setCc] = React.useState("");
  const [bcc, setBcc] = React.useState("");
  const [showCc, setShowCc] = React.useState(false);
  const [showBcc, setShowBcc] = React.useState(false);
  const [subject, setSubject] = React.useState(initialSubject);
  const [message, setMessage] = React.useState("");
  const [files, setFiles] = React.useState<File[]>([]);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setTo(initialTo);
    setSubject(initialSubject);
  }, [accountId, contactId, initialSubject, initialTo, opportunityId]);

  async function getAccessToken() {
    const { data } = await getSupabaseClient().auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("Your session has expired. Sign in again.");
    return token;
  }

  async function openComposer() {
    setOpen(true);
    setChecking(true);
    setError(null);
    setNeedsConfiguration(false);
    try {
      const token = await getAccessToken();
      const response = await fetch(`/api/email/status?organizationId=${encodeURIComponent(organizationId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json() as { configured?: boolean; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not check outbound email configuration.");
      setNeedsConfiguration(!result.configured);
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : "Could not check outbound email configuration.");
    } finally {
      setChecking(false);
    }
  }

  function addFiles(selectedFiles: FileList | null) {
    if (!selectedFiles) return;
    const additions = Array.from(selectedFiles);
    if (files.length + additions.length > MAX_FILES) {
      setError(`Attach no more than ${MAX_FILES} files.`);
      return;
    }
    if ([...files, ...additions].reduce((total, file) => total + file.size, 0) > MAX_FILE_BYTES) {
      setError("Attachments must total 20 MB or less.");
      return;
    }
    setError(null);
    setFiles((current) => [...current, ...additions]);
  }

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const token = await getAccessToken();
      const form = new FormData();
      form.set("organizationId", organizationId);
      form.set("to", to);
      form.set("cc", cc);
      form.set("bcc", bcc);
      form.set("subject", subject);
      form.set("message", message);
      if (opportunityId) form.set("opportunityId", opportunityId);
      if (accountId) form.set("accountId", accountId);
      if (contactId) form.set("contactId", contactId);
      files.forEach((file) => form.append("attachments", file, file.name));

      const response = await fetch("/api/email/send", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const result = await response.json() as { error?: string; needsConfiguration?: boolean; warning?: string };
      if (!response.ok) {
        if (result.needsConfiguration) setNeedsConfiguration(true);
        throw new Error(result.error ?? "The email could not be sent.");
      }

      window.dispatchEvent(new CustomEvent("salesflow:email-sent", {
        detail: { opportunityId, accountId, contactId },
      }));
      toast({
        title: "Email sent.",
        description: result.warning ?? "The message has been recorded in the workspace activity.",
        variant: result.warning ? "default" : "success",
      });
      setOpen(false);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "The email could not be sent.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={compact ? "icon-sm" : "sm"}
        aria-label={compact ? label : undefined}
        onClick={(event) => {
          event.stopPropagation();
          void openComposer();
        }}
      >
        <Mail className="h-4 w-4" /> {!compact ? label : null}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          {needsConfiguration ? (
            <>
              <DialogHeader>
                <DialogTitle>Set up outbound email</DialogTitle>
                <DialogDescription>
                  Customer emails use your organization&apos;s sender. Add Custom SMTP or Custom Resend in Settings to start sending.
                </DialogDescription>
              </DialogHeader>
              {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
              <DialogFooter>
                <Button asChild><Link href="/settings">Configure email in Settings</Link></Button>
              </DialogFooter>
            </>
          ) : (
            <form className="space-y-4" onSubmit={(event) => void send(event)}>
              <DialogHeader>
                <DialogTitle>Send email</DialogTitle>
                <DialogDescription>
                  Email will be sent using your organization&apos;s configured provider.
                </DialogDescription>
              </DialogHeader>
              {checking ? <p role="status" className="text-sm text-muted-foreground">Checking email configuration…</p> : null}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="compose-to">To</Label>
                  <div className="flex gap-2 text-xs">
                    <button type="button" className="text-primary hover:underline" onClick={() => setShowCc((value) => !value)}>CC</button>
                    <button type="button" className="text-primary hover:underline" onClick={() => setShowBcc((value) => !value)}>BCC</button>
                  </div>
                </div>
                <Input id="compose-to" className={fieldClass} value={to} onChange={(event) => setTo(event.target.value)} placeholder="name@example.com" required />
              </div>
              {showCc ? <div className="space-y-2"><Label htmlFor="compose-cc">CC</Label><Input id="compose-cc" className={fieldClass} value={cc} onChange={(event) => setCc(event.target.value)} placeholder="Separate multiple addresses with commas" /></div> : null}
              {showBcc ? <div className="space-y-2"><Label htmlFor="compose-bcc">BCC</Label><Input id="compose-bcc" className={fieldClass} value={bcc} onChange={(event) => setBcc(event.target.value)} placeholder="Separate multiple addresses with commas" /></div> : null}
              <div className="space-y-2"><Label htmlFor="compose-subject">Subject</Label><Input id="compose-subject" className={fieldClass} value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={255} required /></div>
              <div className="space-y-2"><Label htmlFor="compose-message">Message</Label><Textarea id="compose-message" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={100000} rows={7} required /></div>
              <div className="space-y-2">
                <Label htmlFor="compose-attachments">Attachments (up to 10 files, 20 MB total)</Label>
                <Input id="compose-attachments" type="file" multiple onChange={(event) => { addFiles(event.target.files); event.currentTarget.value = ""; }} />
                {files.length ? (
                  <ul className="space-y-1">
                    {files.map((file, index) => (
                      <li key={`${file.name}-${file.lastModified}-${index}`} className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="flex min-w-0 items-center gap-1.5 truncate"><Paperclip className="h-3.5 w-3.5 shrink-0" />{file.name}</span>
                        <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}><X className="h-4 w-4" /></button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
              {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={pending || checking || needsConfiguration}>{pending ? "Sending…" : "Send email"}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
