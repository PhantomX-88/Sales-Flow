"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/use-toast";
import { getSupabaseClient } from "@/lib/supabase";

type Provider = "smtp" | "resend" | null;
type Encryption = "ssl" | "starttls" | "none";

interface EmailSettings {
  provider: Provider;
  smtpHost: string;
  smtpPort: number;
  smtpEncryption: Encryption;
  smtpUser: string;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  smtpPasswordSet: boolean;
  resendApiKeySet: boolean;
}

const EMPTY_SETTINGS: EmailSettings = {
  provider: null,
  smtpHost: "",
  smtpPort: 587,
  smtpEncryption: "starttls",
  smtpUser: "",
  fromName: "",
  fromEmail: "",
  replyTo: "",
  smtpPasswordSet: false,
  resendApiKeySet: false,
};

const inputClass = "h-10 w-full rounded-lg border border-input bg-card px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

async function authenticatedFetch(url: string, init: RequestInit) {
  const { data } = await getSupabaseClient().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Your session has expired. Sign in again.");
  return fetch(url, {
    ...init,
    headers: {
      ...init.headers,
      Authorization: `Bearer ${token}`,
    },
  });
}

export function EmailSettingsForm({ organizationId }: { organizationId: string }) {
  const [settings, setSettings] = React.useState<EmailSettings>(EMPTY_SETTINGS);
  const [smtpPassword, setSmtpPassword] = React.useState("");
  const [resendApiKey, setResendApiKey] = React.useState("");
  const [testAddress, setTestAddress] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [response, userResult] = await Promise.all([
          authenticatedFetch(`/api/organization/email?organizationId=${encodeURIComponent(organizationId)}`, { method: "GET" }),
          getSupabaseClient().auth.getUser(),
        ]);
        const result = await response.json() as { settings?: EmailSettings; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load email settings.");
        if (!active) return;
        setSettings({ ...EMPTY_SETTINGS, ...result.settings });
        setTestAddress(userResult.data.user?.email ?? "");
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Could not load email settings.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [organizationId]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await authenticatedFetch("/api/organization/email", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId,
          provider: settings.provider,
          smtpHost: settings.smtpHost,
          smtpPort: settings.smtpPort,
          smtpEncryption: settings.smtpEncryption,
          smtpUser: settings.smtpUser,
          smtpPassword,
          resendApiKey,
          fromName: settings.fromName,
          fromEmail: settings.fromEmail,
          replyTo: settings.replyTo,
        }),
      });
      const result = await response.json() as { settings?: EmailSettings; error?: string };
      if (!response.ok || !result.settings) throw new Error(result.error ?? "Email settings could not be saved.");
      setSettings({ ...EMPTY_SETTINGS, ...result.settings });
      setSmtpPassword("");
      setResendApiKey("");
      toast({ title: "Email settings saved.", variant: "success" });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Email settings could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function testConnection() {
    setTesting(true);
    setError(null);
    try {
      const saveResponse = await authenticatedFetch("/api/organization/email", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId,
          provider: settings.provider,
          smtpHost: settings.smtpHost,
          smtpPort: settings.smtpPort,
          smtpEncryption: settings.smtpEncryption,
          smtpUser: settings.smtpUser,
          smtpPassword,
          resendApiKey,
          fromName: settings.fromName,
          fromEmail: settings.fromEmail,
          replyTo: settings.replyTo,
        }),
      });
      const saved = await saveResponse.json() as { settings?: EmailSettings; error?: string };
      if (!saveResponse.ok || !saved.settings) {
        throw new Error(saved.error ?? "Save the email settings before testing.");
      }
      setSettings({ ...EMPTY_SETTINGS, ...saved.settings });
      setSmtpPassword("");
      setResendApiKey("");

      const response = await authenticatedFetch("/api/organization/email/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, to: testAddress }),
      });
      const result = await response.json() as { message?: string; error?: string };
      if (!response.ok) throw new Error(result.error ?? "The connection test failed.");
      toast({ title: "Email test sent.", description: result.message, variant: "success" });
    } catch (testError) {
      setError(testError instanceof Error ? testError.message : "The connection test failed.");
    } finally {
      setTesting(false);
    }
  }

  function update<K extends keyof EmailSettings>(key: K, value: EmailSettings[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  if (loading) return <p className="text-sm text-muted-foreground">Loading secure email settings…</p>;

  return (
    <form className="space-y-5" onSubmit={save}>
      <div>
        <h2 className="text-[15px] font-semibold tracking-tight">Email configuration</h2>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Team invitations use SalesFlow email. Customer and deal emails use this organization sender.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="email-provider">Outbound provider</Label>
        <select
          id="email-provider"
          className={inputClass}
          value={settings.provider ?? ""}
          onChange={(event) => update("provider", event.target.value === "smtp" || event.target.value === "resend" ? event.target.value : null)}
        >
          <option value="">Not configured</option>
          <option value="smtp">Custom SMTP</option>
          <option value="resend">Custom Resend</option>
        </select>
      </div>

      {settings.provider === "smtp" ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="smtp-host">SMTP host</Label><Input id="smtp-host" value={settings.smtpHost} onChange={(event) => update("smtpHost", event.target.value)} placeholder="mail.example.com" required /></div>
            <div className="space-y-2"><Label htmlFor="smtp-port">Port</Label><Input id="smtp-port" type="number" min={1} max={65535} value={settings.smtpPort} onChange={(event) => update("smtpPort", Number(event.target.value))} required /></div>
            <div className="space-y-2"><Label htmlFor="smtp-encryption">Encryption</Label><select id="smtp-encryption" className={inputClass} value={settings.smtpEncryption} onChange={(event) => update("smtpEncryption", event.target.value as Encryption)}><option value="ssl">SSL/TLS</option><option value="starttls">STARTTLS</option><option value="none">None</option></select></div>
            <div className="space-y-2"><Label htmlFor="smtp-username">Username</Label><Input id="smtp-username" value={settings.smtpUser} onChange={(event) => update("smtpUser", event.target.value)} autoComplete="username" required /></div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="smtp-password">Password or app password</Label>
            <Input id="smtp-password" type="password" value={smtpPassword} onChange={(event) => setSmtpPassword(event.target.value)} autoComplete="new-password" placeholder={settings.smtpPasswordSet ? "Saved securely — enter a new value to replace" : "Enter SMTP password"} required={!settings.smtpPasswordSet} />
          </div>
        </>
      ) : null}

      {settings.provider === "resend" ? (
        <div className="space-y-2">
          <Label htmlFor="org-resend-key">Organization Resend API key</Label>
          <Input id="org-resend-key" type="password" value={resendApiKey} onChange={(event) => setResendApiKey(event.target.value)} autoComplete="new-password" placeholder={settings.resendApiKeySet ? "Saved securely — enter a new value to replace" : "re_…"} required={!settings.resendApiKeySet} />
        </div>
      ) : null}

      {settings.provider ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="sender-name">Verified From name</Label><Input id="sender-name" value={settings.fromName} onChange={(event) => update("fromName", event.target.value)} maxLength={120} required /></div>
          <div className="space-y-2"><Label htmlFor="sender-email">Verified From email</Label><Input id="sender-email" type="email" value={settings.fromEmail} onChange={(event) => update("fromEmail", event.target.value)} required /></div>
          <div className="space-y-2 sm:col-span-2"><Label htmlFor="reply-to">Default Reply-To (optional)</Label><Input id="reply-to" type="email" value={settings.replyTo} onChange={(event) => update("replyTo", event.target.value)} /></div>
        </div>
      ) : (
        <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-foreground">
          Customer and deal email sending is not configured. Choose Custom SMTP or Custom Resend to get started.
        </p>
      )}

      {settings.provider ? (
        <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-2">
            <Label htmlFor="test-email-to">Send a test email to</Label>
            <Input id="test-email-to" type="email" value={testAddress} onChange={(event) => setTestAddress(event.target.value)} required />
          </div>
          <Button type="button" variant="outline" onClick={() => void testConnection()} disabled={testing || saving || !testAddress}>
            {testing ? "Testing and sending…" : "Test connection & send test email"}
          </Button>
        </div>
      ) : null}

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" disabled={saving || !settings.provider}>
        {saving ? "Saving securely…" : "Save email settings"}
      </Button>
    </form>
  );
}
