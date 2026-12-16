import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useStore } from "@/lib/store";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Stat } from "@/components/Field";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Trash2, Plus, Send, Upload, Copy, SlidersHorizontal, CalendarClock, FileSignature, Mail, Download, FileDown, TrendingUp, ChevronDown, ChevronUp, History, RefreshCw, IdCard, ShieldCheck, FileText, TriangleAlert, Pencil, LogOut, Archive } from "lucide-react";
import { hasMovedOut } from "@/lib/tenancy";
import { buildTenantLedger, fmtCurrency, todayISO, addDays, dailyRentRate, paidUpToDetails, ausFinancialYear, fyRange, buildFyOptions, formatDateWithWeekday, tenantCycleLabel, vacateSettlement, type LedgerRow } from "@/lib/calculations";
import { bucketBy } from "@/lib/group";
import type { Tenant, Property } from "@/lib/types";

import { toast } from "sonner";
import { DocumentLink } from "@/components/DocumentLink";
import { DuplicateWarningDialog } from "@/components/DuplicateWarningDialog";
import { findDuplicateLedgerEntry, ledgerDuplicateAsMatch, type DuplicateMatch } from "@/lib/billMatch";
import { matchTenantByText, nonPropertyReason, parseBankFeedLine } from "@/lib/feedSuggest";
import { buildLedgerPdf, ledgerFileName as ledgerPdfFileName, LEDGER_SOURCE_LABELS } from "@/lib/ledgerPdf";
import { downloadCsv } from "@/lib/csv";
import { UploadDocumentDialog } from "@/components/UploadDocumentDialog";
import {
  TenantDialog,
  IncreaseRentDialog,
  RenewLeaseDialog,
  DeleteTenantDialog,
  LeaseAgreementWizard,
  RentChangeRow,
  LeaseHistoryRow,
} from "@/components/PropertyShared";
import { TEMPLATES, renderTemplate, type TemplateKey } from "@/lib/templates";
import { useAiExtraction } from "@/lib/useAiExtraction";
import { emailTenant, rentReceivedEmail, ledgerEmail } from "@/lib/tenantEmails";
import { formatMonthLabel, propertyLabel } from "@/lib/format";
import { PropertyOptions } from "@/components/PropertyOptions";
import { buildReminderViews } from "@/lib/dashboardReminders";

export const Route = createFileRoute("/rental")({
  head: () => ({
    meta: [
      { title: "Rental Hub — Landlord OS" },
      { name: "description", content: "Property-driven daily financial workspace: ledgers, payments and reconciliation." },
    ],
  }),
  component: RentalHubPage,
});

function RentalHubPage() {
  const { state } = useStore();
  const [propertyId, setPropertyId] = useState<string>("");

  // Auto-select first property once state hydrates
  useEffect(() => {
    if (!propertyId && state.properties[0]) setPropertyId(state.properties[0].id);
  }, [state.properties, propertyId]);

  const property = state.properties.find((p) => p.id === propertyId);
  // Archived tenants live under Assets → property → Tenancy, not here (restorable from there).
  const tenants = useMemo(
    () => state.tenants.filter((t) => t.propertyId === propertyId && !t.archivedAt),
    [state.tenants, propertyId],
  );
  const archivedCount = state.tenants.filter((t) => t.propertyId === propertyId && t.archivedAt).length;
  const propertyAssetId =
    property?.assetId ?? state.assets.find((a) => a.linkedPropertyId === property?.id)?.id;

  // When a property has more than one tenant, showing every tenant's full ledger stacked at
  // once makes the page unusably long — switch to one-tenant-at-a-time via tabs instead.
  const [activeTenantId, setActiveTenantId] = useState<string>("");
  useEffect(() => {
    if (tenants.length > 0 && !tenants.some((t) => t.id === activeTenantId)) {
      setActiveTenantId(tenants[0].id);
    }
  }, [tenants, activeTenantId]);
  const visibleTenants = tenants.length > 1 ? tenants.filter((t) => t.id === activeTenantId) : tenants;

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Rental Hub</h1>
          <p className="text-sm text-muted-foreground">
            Everything on this page is filtered by the selected property.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={propertyId} onValueChange={setPropertyId}>
            <SelectTrigger className="h-9 w-[260px]">
              <SelectValue placeholder="Select a property" />
            </SelectTrigger>
            <SelectContent>
              <PropertyOptions />
            </SelectContent>
          </Select>
          {property && (
            <LeaseAgreementWizard property={property}>
              <Button size="sm" variant="outline" className="gap-1">
                <FileSignature className="h-4 w-4" /> Create Tenancy Agreement
              </Button>
            </LeaseAgreementWizard>
          )}
          {propertyId && (
            <TenantDialog propertyId={propertyId}>
              <Button size="sm" className="gap-1">
                <Plus className="h-4 w-4" /> Quick-Add Tenant
              </Button>
            </TenantDialog>
          )}
          <BankFeedDialog />
          <UploadDocumentDialog />
        </div>
      </div>

      {!property && (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            Add a property in Assets to get started.
          </CardContent>
        </Card>
      )}

      {property && tenants.length === 0 && (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            No tenants linked to <b>{property.address}</b> yet. Use Quick-Add Tenant above.
          </CardContent>
        </Card>
      )}

      {tenants.length > 1 && (
        <Tabs value={activeTenantId} onValueChange={setActiveTenantId}>
          {/* h-auto: the base TabsList is a fixed 36px tall, so wrapped rows (several tenants on a
              phone) spilled out underneath the content below, which then swallowed the taps. */}
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 sm:w-auto">
            {tenants.map((t) => (
              <TabsTrigger key={t.id} value={t.id} className="min-h-9 whitespace-normal text-left">
                {t.name} — {hasMovedOut(t) ? "moved out" : `${fmtCurrency(t.rentAmount)}/${t.rentFrequency}`}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}

      {archivedCount > 0 && (
        <div className="text-xs text-muted-foreground">
          {archivedCount} archived tenant{archivedCount === 1 ? "" : "s"} —{" "}
          {propertyAssetId ? (
            <Link
              to="/assets/$assetId"
              params={{ assetId: propertyAssetId }}
              search={{ section: "tenancy" }}
              className="text-primary underline"
            >
              view under Assets → {property ? propertyLabel(property) : "property"} → Tenancy
            </Link>
          ) : (
            "view under Assets → property → Tenancy"
          )}
          .
        </div>
      )}

      {visibleTenants.map((t) => (
        <div key={t.id} className="space-y-4">
          <TenantSummaryCard tenant={t} property={property} />
          <TenantLedgerCard tenant={t} />
        </div>
      ))}
    </div>
  );
}

function TenantSummaryCard({ tenant, property }: { tenant: Tenant; property?: Property }) {
  const { state, convertToPeriodic } = useStore();
  const [noticeOpen, setNoticeOpen] = useState<null | TemplateKey>(null);
  const [showHist, setShowHist] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const propertyAddress = tenant.unitAddress || property?.address;
  const history = state.leaseHistory.filter((h) => h.tenantId === tenant.id);
  const rentChanges = state.rentChanges.filter((r) => r.tenantId === tenant.id);
  const settlement = vacateSettlement(tenant, state.ledger, state.invoices, rentChanges);
  const latestRentChange = [...rentChanges].sort((a, b) => (a.changeDate < b.changeDate ? 1 : -1))[0];
  const movedOut = hasMovedOut(tenant);
  // After move-out the ledger stops at the vacating date, so its closing total IS the final account.
  const finalBalance = movedOut ? buildTenantLedger(tenant, state.ledger, state.invoices, rentChanges).total : 0;
  // A tenant who has moved out doesn't need "convert to periodic" on a lapsed fixed term.
  const isExpiredFixedTerm =
    !movedOut && !!tenant.leaseExpiry && tenant.leaseExpiry < todayISO() && tenant.leaseDuration !== "Periodic";
  const hasLeaseDoc = tenant.leaseDocumentFileName && tenant.leaseDocumentFileData;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex flex-wrap items-center gap-2">
          <span>{tenant.name}</span>
          {tenant.bondAmount ? (
            <Badge variant="secondary" className="gap-1 font-normal">
              <ShieldCheck className="h-3 w-3" /> Bond Secured — {fmtCurrency(tenant.bondAmount)}
            </Badge>
          ) : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <div>
            <div className="text-muted-foreground">Lease start</div>
            <div className="mt-0.5 font-medium">{tenant.leaseStart ? formatDateWithWeekday(tenant.leaseStart) : "—"}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Rent cycle</div>
            <div className="mt-0.5 font-medium">{tenant.rentFrequency === "Weekly" ? `${tenantCycleLabel(tenant)} cycle` : tenant.rentFrequency}</div>
            {tenant.rentFrequency === "Weekly" && tenant.rentCycleStartDayEffectiveFrom && (
              <div className="mt-0.5 text-[11px] text-muted-foreground">Effective from {formatDateWithWeekday(tenant.rentCycleStartDayEffectiveFrom)}</div>
            )}
          </div>
          <div>
            <div className="text-muted-foreground">Lease end</div>
            <div className="mt-0.5 font-medium">{tenant.leaseExpiry || "Periodic"}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Last rent increase</div>
            <div className="mt-0.5 font-medium">{tenant.lastRentIncreaseDate || "—"}</div>
          </div>
        </div>

        {(tenant.idProofFileName || tenant.bondTransferFileName || tenant.tenantDocuments?.length || latestRentChange) && (
          <div className="flex flex-wrap items-center gap-1">
            {tenant.idProofFileName && tenant.idProofFileData && (
              <DocumentLink fileName={tenant.idProofFileName} fileData={tenant.idProofFileData}>
                <Badge variant="outline" className="gap-1">
                  <IdCard className="h-3 w-3" /> ID Proof
                </Badge>
              </DocumentLink>
            )}
            {tenant.bondTransferFileName && tenant.bondTransferFileData && (
              <DocumentLink fileName={tenant.bondTransferFileName} fileData={tenant.bondTransferFileData}>
                <Badge variant="outline" className="gap-1">
                  <FileText className="h-3 w-3" /> Bond Transfer
                </Badge>
              </DocumentLink>
            )}
            {tenant.tenantDocuments?.map((d) => (
              <DocumentLink key={d.id} fileName={d.name} fileData={d.data}>
                <Badge variant="outline" className="gap-1" title={d.name}>
                  <FileText className="h-3 w-3" /> {d.category}
                </Badge>
              </DocumentLink>
            ))}
            {latestRentChange && (
              <span className="text-xs text-muted-foreground">
                Previously {fmtCurrency(latestRentChange.oldRent)}/{tenant.rentFrequency} (
                {latestRentChange.newRent > latestRentChange.oldRent ? "increased" : "decreased"}{" "}
                {latestRentChange.changeDate})
              </span>
            )}
          </div>
        )}

        {tenant.vacatingDate && movedOut && (
          <div className="flex flex-wrap items-center gap-2 rounded border border-slate-400/40 bg-muted/50 p-2 text-xs">
            <LogOut className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span>
              <span className="font-medium">Moved out {formatDateWithWeekday(tenant.vacatingDate)}.</span> Rent stopped
              that day.
            </span>
            <span className="font-medium">
              {finalBalance > 0.005
                ? `Final balance owing: ${fmtCurrency(finalBalance)}`
                : finalBalance < -0.005
                  ? `In credit — refund ${fmtCurrency(-finalBalance)}`
                  : "Account settled"}
              {tenant.bondAmount ? (
                <span className="font-normal text-muted-foreground"> · bond held {fmtCurrency(tenant.bondAmount)}</span>
              ) : null}
            </span>
            <ArchiveTenantButton tenant={tenant} compact />
            <TenantDialog propertyId={tenant.propertyId} tenant={tenant}>
              <Button size="sm" variant="outline" className="h-6 px-2 text-xs">
                Still living there? Change date
              </Button>
            </TenantDialog>
          </div>
        )}

        {tenant.vacatingDate && !movedOut && (
          <div className="flex flex-wrap items-center gap-2 rounded border border-amber-500/40 bg-amber-500/5 p-2 text-xs">
            <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span>
              Vacating {formatDateWithWeekday(tenant.vacatingDate)} — rent stops that day.
            </span>
            {settlement && (
              <span className="font-medium">
                {settlement.balance > 0.005
                  ? `Due by move-out: ${fmtCurrency(settlement.balance)}`
                  : settlement.balance < -0.005
                    ? `Paid past move-out — refund ${fmtCurrency(-settlement.balance)}`
                    : "Fully paid to move-out"}
                <span className="font-normal text-muted-foreground">
                  {" "}
                  (rent to {settlement.vacatingDate} {fmtCurrency(settlement.rentToVacate)} − paid{" "}
                  {fmtCurrency(settlement.netPaid)}
                  {tenant.bondAmount ? `; bond held ${fmtCurrency(tenant.bondAmount)}` : ""})
                </span>
              </span>
            )}
          </div>
        )}

        {isExpiredFixedTerm && (
          <div className="flex flex-wrap items-center gap-2 rounded border border-amber-500/40 bg-amber-500/5 p-2 text-xs">
            <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span>Fixed-term lease ended {tenant.leaseExpiry}.</span>
            <Button
              size="sm"
              variant="outline"
              className="h-6 px-2 text-xs"
              onClick={() => {
                if (
                  confirm(
                    `Continue ${tenant.name} on a periodic (rolling) tenancy at the same rent? The fixed term will be archived to lease history — you can still renew into a new fixed term later.`,
                  )
                ) {
                  convertToPeriodic(tenant.id);
                  toast.success("Converted to periodic tenancy. Fixed-term lease archived to history.");
                }
              }}
            >
              Convert to Periodic
            </Button>
            <span className="text-muted-foreground">or renew into a new fixed term below.</span>
          </div>
        )}

        <div>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            onClick={() => setShowActions((v) => !v)}
          >
            <SlidersHorizontal className="h-3 w-3" /> {showActions ? "Hide" : "Manage tenancy"}{" "}
            {showActions ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </Button>
          {showActions && (
            <div className="mt-2 space-y-3">
              <div>
                <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Tenant record
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <TenantDialog propertyId={tenant.propertyId} tenant={tenant}>
                    <Button size="sm" variant="outline" className="gap-1">
                      <Pencil className="h-3.5 w-3.5" /> Edit tenant
                    </Button>
                  </TenantDialog>
                  <ArchiveTenantButton tenant={tenant} />
                  <DeleteTenantDialog
                    tenant={tenant}
                    trigger={
                      <Button size="sm" variant="outline" className="gap-1 text-destructive">
                        <Trash2 className="h-3.5 w-3.5" /> Delete tenant
                      </Button>
                    }
                  />
                  {hasLeaseDoc && (
                    <DocumentLink fileName={tenant.leaseDocumentFileName} fileData={tenant.leaseDocumentFileData}>
                      <Badge variant="outline" className="gap-1">
                        <FileText className="h-3 w-3" /> Lease PDF
                      </Badge>
                    </DocumentLink>
                  )}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Tenancy actions
                </div>
                <div className="flex flex-wrap gap-2">
                  {property && (
                    <LeaseAgreementWizard property={property} tenant={tenant}>
                      <Button size="sm" variant="outline" className="gap-1">
                        <FileSignature className="h-3.5 w-3.5" /> Tenancy Agreement
                      </Button>
                    </LeaseAgreementWizard>
                  )}
                  <IncreaseRentDialog
                    tenant={tenant}
                    trigger={
                      <Button size="sm" variant="outline" className="gap-1">
                        <TrendingUp className="h-3.5 w-3.5" /> Change Rent
                      </Button>
                    }
                  />
                  <RenewLeaseDialog
                    tenant={tenant}
                    trigger={
                      <Button size="sm" variant="outline" className="gap-1">
                        <RefreshCw className="h-3.5 w-3.5" /> Renew Lease
                      </Button>
                    }
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Notices &amp; letters
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1"
                    onClick={() => setNoticeOpen("renewal")}
                  >
                    <FileSignature className="h-3.5 w-3.5" /> Send Lease Renewal Offer
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1"
                    onClick={() => setNoticeOpen("arrears")}
                  >
                    <Mail className="h-3.5 w-3.5" /> Generate Arrears Notice
                  </Button>
                  <RentIncreaseLetterButton tenant={tenant} propertyAddress={propertyAddress} />
                </div>
              </div>

              {(history.length > 0 || rentChanges.length > 0) && (
                <div>
                  <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    Lease &amp; rent history
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => setShowHist((v) => !v)}
                  >
                    <History className="h-3 w-3" /> {showHist ? "Hide" : "Show"} history (
                    {history.length + rentChanges.length})
                  </Button>
                  {showHist && (
                    <div className="mt-2 space-y-1 rounded bg-muted/50 p-2 text-xs">
                      {history.map((h) => (
                        <LeaseHistoryRow key={h.id} entry={h} />
                      ))}
                      {rentChanges.map((r) => (
                        <RentChangeRow key={r.id} entry={r} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <Dialog open={!!noticeOpen} onOpenChange={(o) => !o && setNoticeOpen(null)}>
          {noticeOpen && (
            <TemplateModal
              tenant={tenant}
              // What the tenant actually owes today (rent + invoices, one account) — this was
              // hard-coded to 0, so the 7-day arrears notice always said $0.00.
              outstanding={buildTenantLedger(tenant, state.ledger, state.invoices, state.rentChanges).overdue}
              property={propertyAddress}
              defaultKey={noticeOpen}
            />
          )}
        </Dialog>
      </CardContent>
    </Card>
  );
}

/** Archives a tenant out of the Rental Hub (see store.archiveTenant) after a confirm that states
 * what happens and warns when the account isn't settled. */
function ArchiveTenantButton({ tenant, compact = false }: { tenant: Tenant; compact?: boolean }) {
  const { state, archiveTenant } = useStore();
  const [busy, setBusy] = useState(false);
  const onArchive = async () => {
    const { total } = buildTenantLedger(tenant, state.ledger, state.invoices, state.rentChanges);
    const balanceNote =
      total > 0.005
        ? `

Heads up: ${tenant.name} still owes ${fmtCurrency(total)}.`
        : total < -0.005
          ? `

Heads up: ${tenant.name} is ${fmtCurrency(-total)} in credit (refund due).`
          : "";
    const notMovedOut = !hasMovedOut(tenant)
      ? `

${tenant.name} hasn't moved out${tenant.vacatingDate ? " yet" : " (no vacating date set)"}.`
      : "";
    const ok = confirm(
      `Archive ${tenant.name}?

They'll be hidden from the Rental Hub. Nothing is deleted: their full rental ledger is filed as a PDF, and you can view them or restore them any time under Assets → property → Tenancy.${balanceNote}${notMovedOut}`,
    );
    if (!ok) return;
    setBusy(true);
    try {
      await archiveTenant(tenant.id);
      toast.success(`${tenant.name} archived — find them under Assets → property → Tenancy`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't archive this tenant");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      size="sm"
      variant="outline"
      className={compact ? "h-6 gap-1 px-2 text-xs" : "gap-1"}
      disabled={busy}
      onClick={() => void onArchive()}
    >
      <Archive className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} /> {busy ? "Archiving…" : "Archive tenant"}
    </Button>
  );
}

function RentIncreaseLetterButton({ tenant, propertyAddress }: { tenant: Tenant; propertyAddress?: string }) {
  const [open, setOpen] = useState(false);
  const [newRent, setNewRent] = useState((tenant.rentAmount * 1.05).toFixed(0));
  const [effective, setEffective] = useState(addDays(todayISO(), 60));

  const body = `Dear ${tenant.name},

We are writing to give you formal notice of a rent adjustment at ${propertyAddress ?? "your rental property"}.

Current rent: ${fmtCurrency(tenant.rentAmount)} / ${tenant.rentFrequency}
New rent: ${fmtCurrency(parseFloat(newRent) || 0)} / ${tenant.rentFrequency}
Effective from: ${effective}

This notice is issued in accordance with your tenancy agreement and relevant state legislation. Please let us know if you have any questions.

Kind regards,
The Landlord`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-1">
          <CalendarClock className="h-3.5 w-3.5" /> Generate Rent Increase Letter
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Rent increase letter — {tenant.name}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">New rent (AUD)</Label>
            <Input type="number" value={newRent} onChange={(e) => setNewRent(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Effective from</Label>
            <Input type="date" value={effective} onChange={(e) => setEffective(e.target.value)} />
          </div>
        </div>
        <Textarea className="min-h-[240px] font-mono text-xs" value={body} readOnly />
        <DialogFooter>
          <Button
            className="gap-1"
            onClick={() => {
              navigator.clipboard.writeText(body);
              toast.success("Letter copied to clipboard");
            }}
          >
            <Copy className="h-4 w-4" /> Copy to clipboard
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const SOURCE_LABELS = LEDGER_SOURCE_LABELS;

function LedgerRowsTable({
  rows,
  onDelete,
}: {
  rows: LedgerRow[];
  onDelete: (row: LedgerRow) => void;
}) {
  return (
    <>
    {/* Phones: one stacked card per row instead of a 6-column table that needs sideways scrolling. */}
    <ul className="divide-y rounded border sm:hidden">
      {rows.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">No transactions in this period.</li>}
      {rows.map((r) => (
        <li key={r.id} className={"flex items-start gap-2 p-3 " + (r.isDue ? "bg-muted/30" : "")}>
          <div className="min-w-0 flex-1">
            <div className="text-sm">{r.description}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              {r.date}
              {r.source && r.source !== "manual" && (
                <Badge variant="outline" className="text-[10px]">
                  {SOURCE_LABELS[r.source] ?? r.source}
                </Badge>
              )}
              {r.invoiceStatus && (
                <Badge variant={r.invoiceStatus === "Paid" ? "secondary" : "outline"} className="text-[10px]">
                  {r.invoiceStatus}
                </Badge>
              )}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div className={"text-sm font-medium " + (r.credit ? "text-emerald-600" : "")}>
              {r.credit ? `+${fmtCurrency(r.credit)}` : r.debit ? fmtCurrency(r.debit) : ""}
            </div>
            <div className={"text-xs " + (r.balance > 0 ? "text-destructive" : "text-emerald-600")}>
              Bal {fmtCurrency(r.balance)}
            </div>
          </div>
          {r.canDelete && (r.entryId || r.invoiceId) && (
            <Button size="icon" variant="ghost" className="shrink-0" aria-label="Delete" onClick={() => onDelete(r)}>
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </li>
      ))}
    </ul>
    <div className="hidden overflow-x-auto rounded border sm:block">
      <table className="w-full text-sm">
        <thead className="bg-muted">
          <tr>
            <th className="px-3 py-2 text-left">Date</th>
            <th className="px-3 py-2 text-left">Description</th>
            <th className="px-3 py-2 text-right">Debit</th>
            <th className="px-3 py-2 text-right">Credit</th>
            <th className="px-3 py-2 text-right">Balance</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={6} className="p-4 text-center text-muted-foreground">
                No transactions in this period.
              </td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.id} className={"border-t " + (r.isDue ? "bg-muted/30" : "")}>
              <td className="px-3 py-2 text-xs">{r.date}</td>
              <td className="px-3 py-2">
                {r.description}
                {r.source && r.source !== "manual" && (
                  <Badge variant="outline" className="ml-2 text-[10px]">
                    {SOURCE_LABELS[r.source] ?? r.source}
                  </Badge>
                )}
              </td>
              <td className="px-3 py-2 text-right">{r.debit ? fmtCurrency(r.debit) : ""}</td>
              <td className="px-3 py-2 text-right text-emerald-600">
                {r.credit ? fmtCurrency(r.credit) : ""}
              </td>
              <td
                className={
                  "px-3 py-2 text-right font-medium " +
                  (r.balance > 0 ? "text-destructive" : "text-emerald-600")
                }
              >
                {fmtCurrency(r.balance)}
              </td>
              <td className="px-3 py-2 text-right">
                <div className="flex justify-end gap-1">
                  {r.invoiceStatus && (
                    <Badge variant={r.invoiceStatus === "Paid" ? "secondary" : "outline"} className="text-[10px]">
                      {r.invoiceStatus}
                    </Badge>
                  )}
                  {r.canDelete && (r.entryId || r.invoiceId) && (
                    <Button size="icon" variant="ghost" onClick={() => onDelete(r)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

function LedgerGroupSection({
  label,
  rows,
  onDelete,
}: {
  label: string;
  rows: LedgerRow[];
  onDelete: (row: LedgerRow) => void;
}) {
  const [open, setOpen] = useState(false);
  const subtotal = rows.reduce(
    (acc, r) => ({ debit: acc.debit + r.debit, credit: acc.credit + r.credit }),
    { debit: 0, credit: 0 },
  );
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded border">
      <CollapsibleTrigger asChild>
        <button type="button" className="flex w-full items-center justify-between gap-2 p-3 text-left text-sm">
          <span className="flex items-center gap-2 font-medium">
            {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            {label}
          </span>
          <span className="flex gap-3 text-xs text-muted-foreground">
            <span>Debit {fmtCurrency(subtotal.debit)}</span>
            <span className="text-emerald-600">Credit {fmtCurrency(subtotal.credit)}</span>
          </span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t p-2">
        <LedgerRowsTable rows={rows} onDelete={onDelete} />
      </CollapsibleContent>
    </Collapsible>
  );
}

function LedgerTotalsFooter({ debit, credit }: { debit: number; credit: number }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-4 rounded border bg-muted/50 p-3 text-sm font-medium">
      <span>Total Debit: {fmtCurrency(debit)}</span>
      <span className="text-emerald-600">Total Credit: {fmtCurrency(credit)}</span>
      <span>Net: {fmtCurrency(debit - credit)}</span>
    </div>
  );
}

function TenantLedgerCard({ tenant }: { tenant: Tenant }) {
  const { state, addLedger, deleteLedger, deleteInvoice, setInvoiceReminder } = useStore();
  const { rows, total, overdue, outstandingRent, outstandingInvoices, nextDue } = buildTenantLedger(
    tenant,
    state.ledger,
    state.invoices,
    state.rentChanges,
  );
  const [amount, setAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [paymentDescription, setPaymentDescription] = useState("");
  const [fy, setFy] = useState<string>("all");
  const [groupBy, setGroupBy] = useState<"none" | "month" | "fy">("month");

  const propertyAddress = tenant.unitAddress || state.properties.find((p) => p.id === tenant.propertyId)?.address || "";
  // Derived live from the whole account (payments less invoices/charges), not the persisted copy.
  const paidUpTo = paidUpToDetails(tenant, state.ledger, state.rentChanges, state.invoices);
  const lastPayment = [...rows]
    .filter((r) => r.credit > 0)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];

  const fyOptions = useMemo(() => buildFyOptions(5), []);
  // Open invoice reminders for this tenant — same source as the Dashboard board (database-backed,
  // closed automatically once the invoice is paid), so "Mark done" here shows there too.
  const rechargeReminders = useMemo(() => {
    const open = new Set(
      buildReminderViews(state)
        .filter((r) => r.kind === "invoice" && r.tenantId === tenant.id && !r.completed)
        .map((r) => r.id),
    );
    return state.invoices.filter((i) => open.has(i.id)).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1));
  }, [state.reminders, state.tenants, state.ledger, state.invoices, state.rentChanges, tenant.id]);

  // Filtering/grouping only affects what's displayed/exported — arrears Stats above always
  // reflect the tenant's full unfiltered history.
  const filteredRows = useMemo(() => {
    if (fy === "all") return rows;
    const { start, end } = fyRange(fy);
    return rows.filter((r) => r.date >= start && r.date <= end);
  }, [rows, fy]);

  const totals = useMemo(
    () =>
      filteredRows.reduce(
        (acc, r) => ({ debit: acc.debit + r.debit, credit: acc.credit + r.credit }),
        { debit: 0, credit: 0 },
      ),
    [filteredRows],
  );

  const groups = useMemo(() => {
    if (groupBy === "none") return null;
    const map = bucketBy(filteredRows, (r) => (groupBy === "month" ? r.date.slice(0, 7) : ausFinancialYear(r.date)));
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }, [filteredRows, groupBy]);

  // A payment that looks like one already on the ledger (same amount, within a few days) waits
  // here for the landlord to confirm via DuplicateWarningDialog instead of posting straight away.
  const [duplicateMatch, setDuplicateMatch] = useState<DuplicateMatch | null>(null);

  const postPayment = (force = false) => {
    const val = parseFloat(amount);
    if (!val || val <= 0) return toast.error("Enter a valid amount");
    if (!paymentDate) return toast.error("Enter the date the payment was received");
    if (!force) {
      const dup = findDuplicateLedgerEntry(state.ledger, { tenantId: tenant.id, amount: val, date: paymentDate });
      if (dup) return setDuplicateMatch(ledgerDuplicateAsMatch(dup));
    }
    setDuplicateMatch(null);
    const rate = dailyRentRate(tenant.rentAmount, tenant.rentFrequency);
    // 1 week (weekly rent) = 7 days; 9 weeks = 63 days. Never off-by-one.
    const daysCovered = Math.floor(val / rate);
    // The store re-derives paidUpToDate from lease start + the whole account (credits less invoices/charges).
    const customDescription = paymentDescription.trim();
    addLedger({
      tenantId: tenant.id,
      date: paymentDate,
      type: "Rent Payment",
      description: customDescription || `Payment received (${daysCovered} days)`,
      debit: 0,
      credit: val,
      ...(customDescription ? { manual: true } : {}),
      source: "manual",
    });
    setAmount("");
    setPaymentDescription("");
    setPaymentDate(todayISO());
    toast.success(`Posted ${fmtCurrency(val)} — paid-up date recalculated (${daysCovered} days).`);
  };

  /** Emails a short "rent received" confirmation — the just-entered payment amount/date if the
   * landlord has typed one in, otherwise the most recent actual payment on this tenant's ledger.
   * Always states the paid-up-to date derived from the whole ledger rather than anything
   * computed locally, so it can never say something the ledger itself doesn't back up. */
  const emailRentReceived = () => {
    const typedAmount = parseFloat(amount);
    const lastPayment = rows.filter((r) => r.credit > 0).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    const receivedAmount = typedAmount > 0 ? typedAmount : lastPayment?.credit;
    const receivedDate = typedAmount > 0 ? paymentDate : lastPayment?.date;
    if (!receivedAmount) return toast.error("No rent payment to reference — enter an amount or post a payment first");
    void emailTenant(
      tenant,
      rentReceivedEmail({
        tenantName: tenant.name,
        propertyLabel: propertyAddress,
        amount: receivedAmount,
        date: receivedDate,
        paidUpTo: paidUpTo.date,
        landlordName: state.landlordProfile.fullName,
      }),
    );
  };

  const removeRow = (row: LedgerRow) => {
    if (row.invoiceId) {
      deleteInvoice(row.invoiceId);
      toast.success("Invoice removed");
      return;
    }
    if (row.entryId) {
      deleteLedger(row.entryId);
      toast.success("Ledger entry reversed — paid-up date recalculated");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex flex-wrap items-center justify-between gap-2">
          <span>Ledger — {fmtCurrency(tenant.rentAmount)}/{tenant.rentFrequency}</span>
          <div className="flex flex-wrap items-center gap-2">
            {/* Owing = overdue as of today. The closing balance also carries the rest of the current
                rent cycle (charged in advance), which a tenant paid up to a future date doesn't owe yet. */}
            <Badge variant={overdue > 0.01 ? "destructive" : "secondary"}>
              {overdue > 0.01 ? `Owes ${fmtCurrency(overdue)}` : "Up to date"}
            </Badge>
            <LedgerExportButtons
              tenant={tenant}
              propertyAddress={propertyAddress}
              rows={filteredRows}
              total={total}
              paidUpTo={paidUpTo.date}
            />
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-md bg-muted p-3">
            <div className="text-xs text-muted-foreground">Paid up to / cycle</div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-medium">
                  {paidUpTo.extra > 0
                    ? `${formatDateWithWeekday(paidUpTo.date)} + ${fmtCurrency(paidUpTo.extra)} extra`
                    : formatDateWithWeekday(paidUpTo.date)}
                </div>
                {tenant.rentFrequency === "Weekly" && (
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {tenantCycleLabel(tenant)}
                    {tenant.rentCycleStartDayEffectiveFrom && (
                      <span className="ml-1">· effective from {formatDateWithWeekday(tenant.rentCycleStartDayEffectiveFrom)}</span>
                    )}
                  </div>
                )}
              </div>
              <TenantDialog propertyId={tenant.propertyId} tenant={tenant}>
                <Button size="icon" variant="ghost" className="h-6 w-6 shrink-0" title="Edit rent cycle and effective date">
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
              </TenantDialog>
            </div>
          </div>
          <Stat
            label="Next rent due"
            value={hasMovedOut(tenant) ? `None — moved out ${tenant.vacatingDate}` : formatDateWithWeekday(nextDue)}
          />
          <Stat label="Last payment" value={lastPayment ? `${fmtCurrency(lastPayment.credit)} · ${formatDateWithWeekday(lastPayment.date)}` : "—"} />
          <Stat label="Rent overdue" value={fmtCurrency(outstandingRent)} />
        </div>

        {rechargeReminders.length > 0 && (
          <div className="rounded border bg-muted/40 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-sm font-medium">Recharge reminders</div>
              <Badge variant="outline" className="text-[10px]">No financial entry</Badge>
            </div>
            <div className="space-y-2">
              {rechargeReminders.map((invoice) => (
                <div key={invoice.id} className="flex items-center justify-between gap-3 rounded border bg-background px-2 py-1.5 text-xs">
                  <div>
                    <div className="font-medium">{invoice.chargeType} — {fmtCurrency(invoice.amountDue)}</div>
                    <div className="text-muted-foreground">Due {formatDateWithWeekday(invoice.dueDate)} · {invoice.description || "Recharge"}</div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2"
                    onClick={() => setInvoiceReminder(invoice.id, { completed: true })}
                  >
                    Mark done
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Payment amount</Label>
            <Input
              placeholder="Payment amount"
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="max-w-[180px]"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Date received</Label>
            <Input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="max-w-[180px]"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Description (optional)</Label>
            <Input
              placeholder="e.g. Water usage payment"
              value={paymentDescription}
              onChange={(e) => setPaymentDescription(e.target.value)}
              className="w-[220px]"
            />
          </div>
          <Button onClick={() => postPayment()}>Post Payment</Button>
          <DuplicateWarningDialog
            match={duplicateMatch}
            onCancel={() => setDuplicateMatch(null)}
            onSaveAnyway={() => postPayment(true)}
          />
          <AdjustmentDialog tenant={tenant} />
          <Button variant="outline" className="gap-1" onClick={emailRentReceived} disabled={!tenant.email}>
            <Mail className="h-4 w-4" /> Email Tenant
          </Button>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Financial year</Label>
            <Select value={fy} onValueChange={setFy}>
              <SelectTrigger className="w-[160px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All time</SelectItem>
                {fyOptions.map((y) => (
                  <SelectItem key={y} value={y}>
                    FY {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Group by</Label>
            <Select value={groupBy} onValueChange={(v) => setGroupBy(v as typeof groupBy)}>
              <SelectTrigger className="w-[180px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No grouping</SelectItem>
                <SelectItem value="month">By month</SelectItem>
                <SelectItem value="fy">By financial year</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {groupBy === "none" || !groups ? (
          <LedgerRowsTable rows={filteredRows} onDelete={removeRow} />
        ) : (
          <div className="space-y-2">
            {groups.length === 0 && (
              <div className="rounded border p-4 text-center text-sm text-muted-foreground">
                No transactions in this period.
              </div>
            )}
            {groups.map(([key, groupRows]) => (
              <LedgerGroupSection
                key={key}
                label={groupBy === "month" ? formatMonthLabel(key) : `FY ${key}`}
                rows={groupRows}
                onDelete={removeRow}
              />
            ))}
          </div>
        )}

        <LedgerTotalsFooter debit={totals.debit} credit={totals.credit} />
      </CardContent>
    </Card>
  );
}

function AdjustmentDialog({ tenant }: { tenant: Tenant }) {
  const { addLedger } = useStore();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"Credit" | "Debit">("Credit");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(todayISO());

  const post = () => {
    const val = parseFloat(amount);
    if (!val || val <= 0) return toast.error("Enter a valid amount");
    if (!description) return toast.error("Description required");
    addLedger({
      tenantId: tenant.id,
      date,
      type: kind === "Credit" ? "Adjustment Credit" : "Adjustment Debit",
      description: `Adjustment: ${description}`,
      debit: kind === "Debit" ? val : 0,
      credit: kind === "Credit" ? val : 0,
      manual: true,
      source: "manual",
    });
    setOpen(false);
    setAmount("");
    setDescription("");
    toast.success(`One-off ${kind.toLowerCase()} adjustment posted`);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-1">
          <SlidersHorizontal className="h-3 w-3" /> Add Adjustment
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>One-off ledger adjustment</DialogTitle>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          Modifies this billing cycle's running balance only. Does not change the tenant's base rent.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">Type</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as "Credit" | "Debit")}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Credit">Credit (reduce balance owed)</SelectItem>
                <SelectItem value="Debit">Debit (charge tenant)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Amount (AUD)</Label>
            <Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Date</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label className="text-xs">Description</Label>
            <Input
              placeholder="e.g. 1-week rent reduction while hot water repaired"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={post}>Post Adjustment</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TemplateModal({
  tenant,
  outstanding,
  property,
  defaultKey,
}: {
  tenant: Tenant;
  outstanding: number;
  property?: string;
  defaultKey?: TemplateKey;
}) {
  const [tpl, setTpl] = useState<TemplateKey>(defaultKey ?? "arrears");
  const text = renderTemplate(tpl, {
    tenant,
    property: property
      ? ({ id: "", address: property, purchasePrice: 0, currentValue: 0 } as any)
      : undefined,
    outstanding,
  });
  return (
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>Generate tenant notice</DialogTitle>
      </DialogHeader>
      <Select value={tpl} onValueChange={(v) => setTpl(v as TemplateKey)}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TEMPLATES.map((t) => (
            <SelectItem key={t.key} value={t.key}>
              {t.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Textarea className="min-h-[240px] font-mono text-xs" value={text} readOnly />
      <DialogFooter>
        <Button
          onClick={() => {
            navigator.clipboard.writeText(text);
            toast.success("Copied to clipboard");
          }}
          className="gap-1"
        >
          <Copy className="h-4 w-4" /> Copy to clipboard
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function LedgerExportButtons({
  tenant,
  propertyAddress,
  rows,
  total,
  paidUpTo,
}: {
  tenant: Tenant;
  propertyAddress: string;
  rows: LedgerRow[];
  total: number;
  paidUpTo: string;
}) {
  const { state } = useStore();
  const header = ["Date", "Description", "Debit", "Credit", "Balance", "Source"];

  const downloadLedgerCsv = () => {
    const rowsData = rows.map((r) => [
      r.date,
      r.description,
      r.debit,
      r.credit,
      r.balance,
      r.source ? SOURCE_LABELS[r.source] ?? r.source : "",
    ]);
    downloadCsv(`ledger-${tenant.name.replace(/\s+/g, "-").toLowerCase()}-${todayISO()}.csv`, header, rowsData);
    toast.success("Ledger CSV downloaded");
  };

  const ledgerFileName = ledgerPdfFileName(tenant);

  const buildPdf = () => buildLedgerPdf({ tenant, propertyAddress, rows, total, paidUpTo });

  const downloadPdf = () => {
    buildPdf().save(ledgerFileName);
    toast.success("Ledger PDF downloaded");
  };

  const emailLedger = () => {
    // No email link (mailto: or a provider's compose URL) can attach a file — that's a browser
    // security restriction, not something any web app can work around. Best available flow:
    // download the PDF so it's ready in Downloads, and open Gmail's web compose (rather than
    // mailto:, which opens whatever the OS has registered — Outlook here) prefilled with a note
    // to attach it.
    void emailTenant(
      tenant,
      ledgerEmail({
        tenantName: tenant.name,
        propertyLabel: propertyAddress,
        totalOutstanding: total,
        paidUpTo,
        landlordName: state.landlordProfile.fullName,
      }),
      { blob: buildPdf().output("blob"), fileName: ledgerFileName },
    );
  };

  return (
    <>
      <Button size="sm" variant="outline" className="gap-1" onClick={downloadLedgerCsv}>
        <Download className="h-3.5 w-3.5" /> CSV
      </Button>
      <Button size="sm" variant="outline" className="gap-1" onClick={downloadPdf}>
        <FileDown className="h-3.5 w-3.5" /> PDF
      </Button>
      <Button size="sm" variant="outline" className="gap-1" onClick={emailLedger}>
        <Send className="h-3.5 w-3.5" /> Email
      </Button>
    </>
  );
}

interface FeedMatch {
  tenant: Tenant;
  amount: number;
  line: string;
  /** The deposit's date, when the line had one. */
  date?: string;
}

interface BankStatementTransaction {
  date: string;
  description: string;
  amount: number;
  direction: "in" | "out";
}

function BankFeedDialog() {
  const { state, addLedger } = useStore();

  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [matches, setMatches] = useState<FeedMatch[]>([]);
  const [confirming, setConfirming] = useState<FeedMatch | null>(null);

  const matchTenant = (line: string, date?: string): Tenant | undefined => matchTenantByText(state.tenants, line, date)?.tenant;

  const parse = () => {
    const lines = text.split(/\r?\n/).filter(Boolean);
    const found: FeedMatch[] = [];
    for (const line of lines) {
      const parsed = parseBankFeedLine(line);
      if (!parsed || nonPropertyReason(line, "in")) continue;
      const { amount, date } = parsed;
      const tenant = matchTenant(line, date);
      if (tenant) found.push({ tenant, amount, line, date });
    }
    if (found.length === 0) toast.error("No matches found");
    setMatches(found);
  };

  // A PDF/photo statement goes through the shared AI-read flow (file checks, readable errors, a
  // read still running when the dialog closes is ignored); the file itself isn't kept.
  const reading = useAiExtraction<{ transactions?: BankStatementTransaction[] }>({
    fn: "extract-bank-statement",
    fallbackError: "Couldn't read this statement",
    apply: (data) => {
      const credits = (data.transactions ?? []).filter((t) => t.direction === "in");
      const found: FeedMatch[] = [];
      for (const t of credits) {
        if (nonPropertyReason(t.description, "in")) continue;
        const tenant = matchTenant(t.description, t.date);
        if (tenant) found.push({ tenant, amount: t.amount, line: `${t.date} ${t.description}`, date: t.date });
      }
      setMatches(found);
      return found.length === 0
        ? { empty: true, message: `Read ${credits.length} deposit(s) but couldn't match any to a tenant` }
        : { empty: false, message: `Matched ${found.length} of ${credits.length} deposit(s)` };
    },
  });
  const extracting = reading.busy;

  const handleFile = async (f: File) => {
    if (f.type === "application/pdf" || f.type.startsWith("image/")) {
      await reading.extract(f);
      return;
    }
    const t = await f.text();
    setText(t);
    toast.success("CSV loaded");
  };

  const confirmingDuplicate = confirming
    ? findDuplicateLedgerEntry(state.ledger, {
        tenantId: confirming.tenant.id,
        amount: confirming.amount,
        date: confirming.date ?? todayISO(),
      })
    : null;

  const post = (m: FeedMatch) => {
    const rate = dailyRentRate(m.tenant.rentAmount, m.tenant.rentFrequency);
    const daysCovered = Math.floor(m.amount / rate);
    addLedger({
      tenantId: m.tenant.id,
      // The deposit's own date when the line had one — stamping today put every imported payment
      // on the wrong day (and out of reach of the duplicate check).
      date: m.date ?? todayISO(),
      type: "Rent Payment",
      description: `Bank feed match (${daysCovered} days)`,
      debit: 0,
      credit: m.amount,
      source: "bank_feed",
    });

    setMatches((ms) => ms.filter((x) => x !== m));
    setConfirming(null);
    toast.success(`Posted ${fmtCurrency(m.amount)} to ${m.tenant.name}`);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1">
          <Upload className="h-4 w-4" /> Bank Feed Import
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Bank feed reconciliation</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Label className="text-xs">Paste bank feed lines, or upload a CSV, PDF or photo of the statement</Label>
          <Textarea
            placeholder="e.g. 2026-07-01 REF-SK-2026 Sarah Kim $720.00"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="min-h-[120px] font-mono text-xs"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="file"
              accept=".csv,text/csv,.txt,application/pdf,image/*"
              onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
              className="max-w-xs"
              disabled={extracting}
            />
            <Button onClick={parse} disabled={extracting}>
              Parse
            </Button>
            {extracting && <span className="text-xs text-muted-foreground">Reading statement…</span>}
          </div>
          {matches.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-muted-foreground">Matches</div>
              {matches.map((m, i) => (
                <div key={i} className="flex items-center justify-between rounded border p-2 text-sm">
                  <div>
                    <div className="font-medium">
                      {fmtCurrency(m.amount)} → {m.tenant.name}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{m.line}</div>
                  </div>
                  <Button size="sm" onClick={() => setConfirming(m)}>
                    Post
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
        {confirming && (
          <Dialog open onOpenChange={() => setConfirming(null)}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Confirm match</DialogTitle>
              </DialogHeader>
              <p className="text-sm">
                Confirm matching {fmtCurrency(confirming.amount)} to {confirming.tenant.name}
                {confirming.date ? ` on ${confirming.date}` : ""}?
              </p>
              {confirmingDuplicate && (
                <p className="rounded border border-amber-500/50 bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-300">
                  Possible duplicate — {fmtCurrency(confirmingDuplicate.credit)} rent payment already on this tenant's
                  ledger dated {confirmingDuplicate.date}
                  {confirmingDuplicate.description ? ` ("${confirmingDuplicate.description}")` : ""}.
                </p>
              )}
              <DialogFooter>
                <Button variant="outline" onClick={() => setConfirming(null)}>
                  Cancel
                </Button>
                <Button variant={confirmingDuplicate ? "destructive" : "default"} onClick={() => post(confirming)}>
                  {confirmingDuplicate ? "Post duplicate anyway" : "Confirm"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </DialogContent>
    </Dialog>
  );
}

