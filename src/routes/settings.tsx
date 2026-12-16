import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect, useMemo } from "react";
import { useStore } from "@/lib/store";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field } from "@/components/Field";
import {
  readFileAsDataUrl,
  formatFileSize,
  edgeFunctionErrorMessage,
  countStorageFiles,
} from "@/lib/files";
import { plural } from "@/lib/format";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { toast } from "sonner";
import {
  User,
  FileText,
  ChevronDown,
  ChevronUp,
  X,
  Plus,
  ShieldCheck,
  HelpCircle,
  HardDrive,
  RefreshCw,
  Cloud,
} from "lucide-react";
import { inspectLeaseTemplate, LEASE_DATA_FIELDS, carryOverMapping } from "@/lib/leaseTemplate";
import type { LeaseTemplateConfig, LeaseTemplateField, ContactPerson } from "@/lib/types";
import { supabase } from "@/integrations/supabase/client";
import { PasswordField } from "@/components/AuthGate";
import {
  getStorageUsageSummary,
  getAccessActivity,
  type StorageUsageSummary,
  type AccessActivitySummary,
} from "@/lib/usage";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Landlord OS" },
      {
        name: "description",
        content: "Manage your landlord profile and notification preferences.",
      },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const { state, updateLandlordProfile } = useStore();
  const [form, setForm] = useState(state.landlordProfile);

  useEffect(() => {
    setForm(state.landlordProfile);
  }, [state.landlordProfile]);

  const save = () => {
    updateLandlordProfile(form);
    toast.success("Profile saved");
  };

  const additionalLandlords = form.additionalLandlords ?? [];
  const updateAdditionalLandlord = (idx: number, patch: Partial<ContactPerson>) => {
    setForm((f) => {
      const next = [...(f.additionalLandlords ?? [])];
      next[idx] = { ...next[idx], ...patch };
      return { ...f, additionalLandlords: next };
    });
  };
  const addAdditionalLandlord = () =>
    setForm((f) => ({
      ...f,
      additionalLandlords: [...(f.additionalLandlords ?? []), { name: "" }],
    }));
  const removeAdditionalLandlord = (idx: number) =>
    setForm((f) => ({
      ...f,
      additionalLandlords: (f.additionalLandlords ?? []).filter((_, i) => i !== idx),
    }));

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Your contact details are used for bill reminders, tenant notices and system alerts.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <User className="h-4 w-4" />
            Landlord Profile
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name">
              <Input
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </Field>
            <Field label="Email address">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </Field>
            <Field label="Phone">
              <Input
                inputMode="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </Field>
          </div>

          <div className="space-y-3 rounded-md border p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium">Additional landlords / owners</div>
                <div className="text-xs text-muted-foreground">
                  Co-owners on title — offered when generating a tenancy agreement.
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1 text-xs"
                onClick={addAdditionalLandlord}
              >
                <Plus className="h-3 w-3" /> Add
              </Button>
            </div>
            {additionalLandlords.map((l, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
                <Field label="Name">
                  <Input
                    value={l.name}
                    onChange={(e) => updateAdditionalLandlord(idx, { name: e.target.value })}
                  />
                </Field>
                <Field label="Email">
                  <Input
                    type="email"
                    value={l.email ?? ""}
                    onChange={(e) => updateAdditionalLandlord(idx, { email: e.target.value })}
                  />
                </Field>
                <Field label="Phone">
                  <Input
                    inputMode="tel"
                    value={l.phone ?? ""}
                    onChange={(e) => updateAdditionalLandlord(idx, { phone: e.target.value })}
                  />
                </Field>
                <Button size="icon" variant="ghost" onClick={() => removeAdditionalLandlord(idx)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-3 rounded-md border p-4">
            <div className="text-sm font-medium">Notification preferences</div>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm">Email notifications</div>
                <div className="text-xs text-muted-foreground">
                  Bill reminders and compliance alerts are prepared with your email pre-filled.
                </div>
              </div>
              <Switch
                checked={form.notifyEmail}
                onCheckedChange={(v) => setForm({ ...form, notifyEmail: v })}
              />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm">SMS notifications</div>
                <div className="text-xs text-muted-foreground">
                  Reserved — will be used when SMS delivery is wired up.
                </div>
              </div>
              <Switch
                checked={form.notifySms}
                onCheckedChange={(v) => setForm({ ...form, notifySms: v })}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button onClick={save}>Save profile</Button>
          </div>
        </CardContent>
      </Card>

      <LeaseTemplateSettings />
      <TenantInfoStatementSettings />
      <AccountSecuritySettings />
      <ConnectedGoogleDriveSettings />
      <StorageUsageSettings />
      <HowThisAppWorks />
    </div>
  );
}

function formatDayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-AU", { month: "short", day: "numeric" });
}

function UsageStatTile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

/** Everything this app stores (photos, receipts, leases, ...) lives in Supabase Storage, fetched
 * only when actually opened (src/lib/files.ts) rather than on every page load — this card gives a
 * landlord a place to watch that in practice: current storage footprint, plus a day-by-day count
 * of real (non-cached) file downloads, the thing that actually drove a past Supabase egress
 * overage before that fix shipped. */
function StorageUsageSettings() {
  const [summary, setSummary] = useState<StorageUsageSummary | null>(null);
  const [activity, setActivity] = useState<AccessActivitySummary | null>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    Promise.all([getStorageUsageSummary(), getAccessActivity(14)]).then(([s, a]) => {
      setSummary(s);
      setActivity(a);
      setLoading(false);
    });
  };

  useEffect(() => {
    load();
  }, []);

  const maxCount = Math.max(1, ...(activity?.byDay.map((d) => d.count) ?? [0]));
  const hasActivity = (activity?.byDay ?? []).some((d) => d.count > 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2 text-base">
          <span className="flex items-center gap-2">
            <HardDrive className="h-4 w-4" />
            Storage &amp; File Usage
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2"
            onClick={load}
            disabled={loading}
            title="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Files only get downloaded when you actually open them, not on every page load — this
          tracks real usage so you can watch it stay low as you use the app.
        </p>

        <div className="grid grid-cols-3 gap-3">
          <UsageStatTile
            label="Stored"
            value={summary ? formatFileSize(summary.bytes) : "—"}
            sub={summary ? `${summary.fileCount} file(s)` : undefined}
          />
          <UsageStatTile label="Downloads today" value={activity ? String(activity.today) : "—"} />
          <UsageStatTile
            label="Downloads (7d)"
            value={activity ? String(activity.last7Days) : "—"}
          />
        </div>

        <div>
          <div className="mb-1 text-xs font-medium text-muted-foreground">
            Real file downloads, last 14 days
          </div>
          {activity && !hasActivity ? (
            <div className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
              No file downloads logged yet — open a document or photo to see activity here.
            </div>
          ) : (
            <TooltipProvider delayDuration={100}>
              <div className="flex h-24 items-end gap-1">
                {(activity?.byDay ?? []).map((d) => (
                  <Tooltip key={d.date}>
                    <TooltipTrigger asChild>
                      <div
                        className="min-h-[4px] flex-1 rounded-t-sm bg-primary/70 transition-colors hover:bg-primary"
                        style={{ height: `${Math.max(4, (d.count / maxCount) * 100)}%` }}
                      />
                    </TooltipTrigger>
                    <TooltipContent>
                      {formatDayLabel(d.date)} — {d.count} download{d.count === 1 ? "" : "s"}
                    </TooltipContent>
                  </Tooltip>
                ))}
              </div>
            </TooltipProvider>
          )}
        </div>

        {hasActivity && (
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full justify-between text-xs"
              >
                View as table
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 max-h-56 overflow-auto rounded border">
              <table className="w-full text-xs">
                <thead className="bg-muted">
                  <tr>
                    <th className="px-2 py-1 text-left">Date</th>
                    <th className="px-2 py-1 text-right">Downloads</th>
                  </tr>
                </thead>
                <tbody>
                  {(activity?.byDay ?? [])
                    .slice()
                    .reverse()
                    .map((d) => (
                      <tr key={d.date} className="border-t">
                        <td className="px-2 py-1">{formatDayLabel(d.date)}</td>
                        <td className="px-2 py-1 text-right">{d.count}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </CollapsibleContent>
          </Collapsible>
        )}
      </CardContent>
    </Card>
  );
}

function AccountSecuritySettings() {
  const [currentEmail, setCurrentEmail] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setCurrentEmail(data.user?.email ?? null));
  }, []);

  const changeEmail = async () => {
    if (!newEmail) return toast.error("Enter a new email address");
    setEmailBusy(true);
    const { error } = await supabase.auth.updateUser({ email: newEmail });
    setEmailBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Check your new email address for a confirmation link");
    setNewEmail("");
  };

  const changePassword = async () => {
    if (newPassword.length < 6) return toast.error("Password must be at least 6 characters");
    setPasswordBusy(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setPasswordBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Password updated");
    setNewPassword("");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-4 w-4" />
          Account &amp; Security
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-3 rounded-md border p-4">
          <div>
            <div className="text-sm font-medium">Login email</div>
            {currentEmail && (
              <div className="text-xs text-muted-foreground">
                Currently signed in as {currentEmail}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1">
              <Field label="New email address">
                <Input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                />
              </Field>
            </div>
            <Button disabled={emailBusy} onClick={changeEmail}>
              Update email
            </Button>
          </div>
        </div>

        <div className="space-y-3 rounded-md border p-4">
          <div className="text-sm font-medium">Password</div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1">
              <PasswordField
                label="New password"
                value={newPassword}
                onChange={setNewPassword}
                autoComplete="new-password"
                onEnter={changePassword}
              />
            </div>
            <Button disabled={passwordBusy} onClick={changePassword}>
              Update password
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

interface DriveConnection {
  status: "disconnected" | "connected" | "error";
  connected_email: string | null;
}

/** Each landlord connects their OWN Google Drive account (OAuth, scope drive.file — the app can
 * only ever see files/folders it itself creates there, never anything else in that Drive) rather
 * than storing files in a shared bucket this app operates. See
 * supabase/functions/oauth-google-drive-start/-callback and
 * supabase/migrations/20260924100000_google_drive_connections.sql. */
function ConnectedGoogleDriveSettings() {
  const { state, refresh } = useStore();
  const [connection, setConnection] = useState<DriveConnection | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = () => {
    setLoading(true);
    supabase
      .from("google_drive_connections")
      .select("status, connected_email")
      .maybeSingle()
      .then(({ data }) => {
        setConnection(
          (data as DriveConnection | null) ?? { status: "disconnected", connected_email: null },
        );
        setLoading(false);
      });
  };

  useEffect(() => {
    load();
    // oauth-google-drive-callback redirects back here with ?drive=connected|error once the
    // consent flow completes — surface that as a toast, then strip the param so a page refresh
    // doesn't re-show it.
    const params = new URLSearchParams(window.location.search);
    const driveParam = params.get("drive");
    if (driveParam === "connected") {
      toast.success("Google Drive connected");
    } else if (driveParam === "error") {
      toast.error("Couldn't connect Google Drive — try again");
    }
    if (driveParam) {
      params.delete("drive");
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`,
      );
    }
  }, []);

  const connect = async () => {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("oauth-google-drive-start");
    setBusy(false);
    if (error || !data?.url) return toast.error("Couldn't start the Google Drive connection");
    window.location.href = data.url;
  };

  const disconnect = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("disconnect_google_drive");
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Google Drive disconnected");
    load();
  };

  // Filing runs automatically after saves too (src/lib/db.ts) — this button also moves anything
  // that fell back to app storage (saved while Drive was disconnected or its link had lapsed).
  const organize = async () => {
    setBusy(true);
    const { data, error, response } = await supabase.functions.invoke("drive-organize", {
      body: { moveStorage: true },
    });
    setBusy(false);
    if (response?.status === 409) load(); // link lapsed — show the Reconnect state
    if (data?.movedToDrive) {
      // The in-memory portfolio still holds the old storage: markers; re-pull it so a later edit
      // can't write one back over the new gdrive: marker.
      await refresh();
    }
    if (error) {
      const moved = data?.movedToDrive
        ? `Moved ${plural(data.movedToDrive, "file")} to Drive, but `
        : "";
      return toast.error(
        `${moved}${data?.moveFailed ? `${plural(data.moveFailed, "file")} couldn't be moved` : await edgeFunctionErrorMessage(error)}`,
      );
    }
    const parts = [
      data?.movedToDrive
        ? `Moved ${plural(data.movedToDrive, "file")} from app storage to Drive`
        : "",
      data?.moved ? `filed ${plural(data.moved, "file")} into folders` : "",
    ].filter(Boolean);
    toast.success(
      parts.length ? parts.join(", ") : "Everything's already in Drive and in its folder",
    );
  };

  const isConnected = connection?.status === "connected";
  const inAppStorage = useMemo(() => countStorageFiles(state), [state]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Cloud className="h-4 w-4" />
          Connected Google Drive
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Files you upload — photos, receipts, leases, statements — are stored in your own Google
          Drive, not a shared bucket, filed by property, financial year and document type. The app
          can only see files it creates there, never anything else already in your Drive.
        </p>
        {!loading && connection?.status !== "disconnected" && inAppStorage > 0 && (
          <div className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
            <span className="font-medium">
              {plural(inAppStorage, "document")} in app storage, not Drive
            </span>{" "}
            — saved while Drive wasn't reachable.{" "}
            {isConnected
              ? "Move to Drive & organise moves them across."
              : "Reconnect Drive, then use Move to Drive & organise."}
          </div>
        )}
        {loading ? (
          <div className="text-xs text-muted-foreground">Loading…</div>
        ) : isConnected ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
            <div>
              <div className="text-sm font-medium">Connected</div>
              {connection?.connected_email && (
                <div className="text-xs text-muted-foreground">{connection.connected_email}</div>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={busy} onClick={organize}>
                {busy ? "Working…" : "Move to Drive & organise"}
              </Button>
              <Button variant="outline" size="sm" disabled={busy} onClick={disconnect}>
                Disconnect
              </Button>
            </div>
          </div>
        ) : connection?.status === "error" ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/50 p-3">
            <div>
              <div className="text-sm font-medium text-destructive">Link expired</div>
              <div className="text-xs text-muted-foreground">
                Google stopped accepting this app's access
                {connection.connected_email ? ` to ${connection.connected_email}` : ""}. Documents
                stored in Drive can't be opened until you reconnect the same Google account.
              </div>
            </div>
            <Button size="sm" disabled={busy} onClick={connect}>
              Reconnect Google Drive
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
            <div className="text-sm">Not connected — new uploads use shared storage for now.</div>
            <Button size="sm" disabled={busy} onClick={connect}>
              Connect Google Drive
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function HowThisAppWorks() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <HelpCircle className="h-4 w-4" />
          How this app works
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-xs text-muted-foreground">
        <p>
          Your login is your own private portfolio — properties, tenants, bills, leases and finances
          you add are visible only to your account, even if someone else signs up for their own
          account on this same app.
        </p>
        <p>
          Anyone who wants their own portfolio creates their own account from the "Create account"
          link on the sign-in screen — there's no shared team login and no way to invite someone
          into your existing portfolio.
        </p>
        <p>
          Forgot your password? Use "Forgot password?" on the sign-in screen, or change it any time
          above once you're signed in. You can sign out from the button in the top-right of the
          header.
        </p>
      </CardContent>
    </Card>
  );
}

function TenantInfoStatementSettings() {
  const { state, updateTenantInfoStatement } = useStore();
  const doc = state.tenantInfoStatement;

  const handleUpload = (f: File | undefined) => {
    if (!f) return;
    if (f.type !== "application/pdf") return toast.error("Please upload a PDF file");
    readFileAsDataUrl(f).then((fileData) => {
      updateTenantInfoStatement({
        fileName: f.name,
        fileData,
        uploadedAt: new Date().toISOString(),
      });
      toast.success("Tenant Information Statement uploaded");
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileText className="h-4 w-4" />
          Tenant Information Statement
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          The official NSW Fair Trading Tenant Information Statement — appended after the filled
          tenancy agreement every time you generate one, since it's required to accompany the
          agreement.
        </p>
        <Input
          type="file"
          accept="application/pdf"
          onChange={(e) => handleUpload(e.target.files?.[0])}
          className="max-w-xs"
        />
        {doc && (
          <div className="flex items-center justify-between rounded-md border bg-muted/30 p-3 text-xs">
            <div>
              <div className="font-medium">{doc.fileName}</div>
              <div className="text-muted-foreground">
                Uploaded {new Date(doc.uploadedAt).toLocaleString("en-AU")}
              </div>
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-[11px]"
              onClick={() => updateTenantInfoStatement(null)}
            >
              Remove
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function LeaseTemplateSettings() {
  const { state, updateLeaseTemplate } = useStore();
  const template = state.leaseTemplate;
  const [busy, setBusy] = useState(false);
  const [showFields, setShowFields] = useState(false);
  // Local editable copy so mapping changes are only persisted on explicit Save.
  const [mapping, setMapping] = useState<LeaseTemplateConfig["mapping"]>(template?.mapping ?? {});

  useEffect(() => {
    setMapping(template?.mapping ?? {});
  }, [template]);

  const handleUpload = (f: File | undefined) => {
    if (!f) return;
    if (f.type !== "application/pdf") return toast.error("Please upload a PDF file");
    readFileAsDataUrl(f).then(async (fileData) => {
      setBusy(true);
      try {
        const fields = await inspectLeaseTemplate(fileData);
        if (fields.length === 0) {
          toast.error("No fillable form fields found — this PDF may not be a fillable template.");
        }
        // Most field names survive between revisions of the same form — only re-map what
        // actually changed, instead of making the landlord redo everything from scratch.
        const {
          mapping: carried,
          carriedCount,
          droppedCount,
        } = carryOverMapping(template?.mapping ?? {}, fields);
        const next: LeaseTemplateConfig = {
          fileName: f.name,
          fileData,
          uploadedAt: new Date().toISOString(),
          fields,
          mapping: carried,
        };
        updateLeaseTemplate(next);
        setMapping(carried);
        if (Object.keys(template?.mapping ?? {}).length > 0) {
          toast.success(
            `Template uploaded — carried over ${carriedCount} field mapping(s)` +
              (droppedCount ? `, ${droppedCount} need re-mapping` : ""),
          );
        } else {
          toast.success(`Template uploaded — found ${fields.length} fillable field(s)`);
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Could not read this PDF");
      } finally {
        setBusy(false);
      }
    });
  };

  const setFieldMapping = (ourKey: string, pdfField: string) => {
    setMapping((m) => {
      const next = { ...m };
      if (!pdfField || pdfField === "__none__") {
        delete next[ourKey];
      } else {
        next[ourKey] = { pdfField };
      }
      return next;
    });
  };

  const toggleChoiceGroup = (ourKey: string) => {
    setMapping((m) => {
      const current = m[ourKey];
      const turningOn = !current?.isChoiceGroup;
      return {
        ...m,
        [ourKey]: turningOn
          ? { pdfField: "", valueMap: current?.valueMap ?? {}, isChoiceGroup: true }
          : { pdfField: "", valueMap: current?.valueMap ?? {} },
      };
    });
  };

  const setValueMapEntry = (ourKey: string, fromValue: string, toOption: string) => {
    setMapping((m) => {
      const current = m[ourKey];
      if (!current) return m;
      return {
        ...m,
        [ourKey]: { ...current, valueMap: { ...(current.valueMap ?? {}), [fromValue]: toOption } },
      };
    });
  };

  const removeValueMapEntry = (ourKey: string, fromValue: string) => {
    setMapping((m) => {
      const current = m[ourKey];
      if (!current?.valueMap) return m;
      const nextValueMap = { ...current.valueMap };
      delete nextValueMap[fromValue];
      return { ...m, [ourKey]: { ...current, valueMap: nextValueMap } };
    });
  };

  const saveMapping = () => {
    if (!template) return;
    updateLeaseTemplate({ ...template, mapping });
    toast.success("Field mapping saved");
  };

  const fieldByName = (name: string) => template?.fields.find((f) => f.name === name);
  const checkboxFieldNames =
    template?.fields.filter((f) => f.type === "checkbox").map((f) => f.name) ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileText className="h-4 w-4" />
          Lease Agreement Template
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Upload your current official fillable tenancy agreement (e.g. your state's Fair Trading
          standard form). New tenancy agreements are generated by filling this exact document —
          nothing here is invented; it's your own sourced template plus the fields you map below.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="file"
            accept="application/pdf"
            disabled={busy}
            onChange={(e) => handleUpload(e.target.files?.[0])}
            className="max-w-xs"
          />
          {busy && <span className="text-xs text-muted-foreground">Reading PDF…</span>}
        </div>

        {template && (
          <>
            <div className="rounded-md border bg-muted/30 p-3 text-xs">
              <div className="font-medium">{template.fileName}</div>
              <div className="text-muted-foreground">
                Uploaded {new Date(template.uploadedAt).toLocaleString("en-AU")} •{" "}
                {template.fields.length} fillable field(s) found
              </div>
            </div>

            {template.fields.length > 0 && (
              <Collapsible open={showFields} onOpenChange={setShowFields}>
                <CollapsibleTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full justify-between"
                  >
                    View raw field names found in this PDF
                    {showFields ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-2 max-h-56 overflow-auto rounded border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted">
                      <tr>
                        <th className="px-2 py-1 text-left">Field name</th>
                        <th className="px-2 py-1 text-left">Type</th>
                        <th className="px-2 py-1 text-left">Options</th>
                      </tr>
                    </thead>
                    <tbody>
                      {template.fields.map((f) => (
                        <tr key={f.name} className="border-t">
                          <td className="px-2 py-1 font-mono">{f.name}</td>
                          <td className="px-2 py-1">{f.type}</td>
                          <td className="px-2 py-1">{f.options?.join(", ") ?? ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CollapsibleContent>
              </Collapsible>
            )}

            <div className="space-y-4">
              <div className="text-sm font-medium">Field mapping</div>
              {(["Agreement", "Landlord", "Property", "Tenant"] as const).map((group) => (
                <div key={group} className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">{group}</div>
                  {LEASE_DATA_FIELDS.filter((f) => f.group === group).map((f) => {
                    const rowMapping = mapping[f.key];
                    const isChoice = rowMapping?.isChoiceGroup ?? false;
                    const targetField =
                      !isChoice && rowMapping ? fieldByName(rowMapping.pdfField) : undefined;
                    return (
                      <div key={f.key} className="rounded-md border p-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="min-w-[220px] text-xs">{f.label}</span>
                          {!isChoice && (
                            <Select
                              value={rowMapping?.pdfField || "__none__"}
                              onValueChange={(v) => setFieldMapping(f.key, v)}
                            >
                              <SelectTrigger className="h-8 w-[260px] text-xs">
                                <SelectValue placeholder="Not mapped" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__none__">Not on this form</SelectItem>
                                {template.fields.map((pf) => (
                                  <SelectItem key={pf.name} value={pf.name}>
                                    {pf.name} ({pf.type})
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                          {checkboxFieldNames.length > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-[11px] text-muted-foreground"
                              onClick={() => toggleChoiceGroup(f.key)}
                            >
                              {isChoice
                                ? "Use a single field instead"
                                : "This is several checkboxes, not one field"}
                            </Button>
                          )}
                        </div>
                        {f.key === "additionalLeaseTerms" && (
                          <div className="mt-1 text-[11px] text-muted-foreground">
                            If no text field is mapped, entered terms are added as a separate page.
                          </div>
                        )}
                        {isChoice ? (
                          <ChoiceGroupEditor
                            checkboxFieldNames={checkboxFieldNames}
                            valueMap={rowMapping?.valueMap ?? {}}
                            onSet={(from, to) => setValueMapEntry(f.key, from, to)}
                            onRemove={(from) => removeValueMapEntry(f.key, from)}
                          />
                        ) : (
                          targetField &&
                          (targetField.type === "radio" || targetField.type === "dropdown") && (
                            <ValueMapEditor
                              targetField={targetField}
                              valueMap={rowMapping?.valueMap ?? {}}
                              onSet={(from, to) => setValueMapEntry(f.key, from, to)}
                              onRemove={(from) => removeValueMapEntry(f.key, from)}
                            />
                          )
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="flex justify-end">
              <Button onClick={saveMapping}>Save field mapping</Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ValueMapEditor({
  targetField,
  valueMap,
  onSet,
  onRemove,
}: {
  targetField: LeaseTemplateField;
  valueMap: Record<string, string>;
  onSet: (from: string, to: string) => void;
  onRemove: (from: string) => void;
}) {
  const [newFrom, setNewFrom] = useState("");
  const options = targetField.options ?? [];

  return (
    <div className="mt-2 space-y-1 rounded bg-muted/30 p-2">
      <div className="text-[11px] text-muted-foreground">
        Map our value → this field's real option (e.g. "Hardwired" → "{options[0] ?? "…"}")
      </div>
      {Object.entries(valueMap).map(([from, to]) => (
        <div key={from} className="flex items-center gap-2 text-xs">
          <span className="w-28 truncate font-mono">{from}</span>
          <span>→</span>
          <Select value={to} onValueChange={(v) => onSet(from, v)}>
            <SelectTrigger className="h-7 w-[180px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((o) => (
                <SelectItem key={o} value={o}>
                  {o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => onRemove(from)}>
            <X className="h-3 w-3" />
          </Button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <Input
          placeholder="e.g. true, Hardwired, Weekly"
          value={newFrom}
          onChange={(e) => setNewFrom(e.target.value)}
          className="h-7 w-28 text-xs"
        />
        <span className="text-xs">→</span>
        <Select
          value=""
          onValueChange={(v) => {
            if (newFrom) {
              onSet(newFrom, v);
              setNewFrom("");
            }
          }}
        >
          <SelectTrigger className="h-7 w-[180px] text-xs">
            <SelectValue placeholder="pick option" />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

function ChoiceGroupEditor({
  checkboxFieldNames,
  valueMap,
  onSet,
  onRemove,
}: {
  checkboxFieldNames: string[];
  valueMap: Record<string, string>;
  onSet: (from: string, to: string) => void;
  onRemove: (from: string) => void;
}) {
  const [newFrom, setNewFrom] = useState("");

  return (
    <div className="mt-2 space-y-1 rounded bg-muted/30 p-2">
      <div className="text-[11px] text-muted-foreground">
        Map our value → the checkbox to tick for it (e.g. "12 Months" → "Check Box 3.2"). A value
        left unmapped ticks nothing.
      </div>
      {Object.entries(valueMap).map(([from, to]) => (
        <div key={from} className="flex items-center gap-2 text-xs">
          <span className="w-28 truncate font-mono">{from}</span>
          <span>→</span>
          <Select value={to} onValueChange={(v) => onSet(from, v)}>
            <SelectTrigger className="h-7 w-[220px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {checkboxFieldNames.map((o) => (
                <SelectItem key={o} value={o}>
                  {o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => onRemove(from)}>
            <X className="h-3 w-3" />
          </Button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <Input
          placeholder="e.g. 12 Months, true, Hardwired"
          value={newFrom}
          onChange={(e) => setNewFrom(e.target.value)}
          className="h-7 w-32 text-xs"
        />
        <span className="text-xs">→</span>
        <Select
          value=""
          onValueChange={(v) => {
            if (newFrom) {
              onSet(newFrom, v);
              setNewFrom("");
            }
          }}
        >
          <SelectTrigger className="h-7 w-[220px] text-xs">
            <SelectValue placeholder="pick checkbox" />
          </SelectTrigger>
          <SelectContent>
            {checkboxFieldNames.map((o) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
