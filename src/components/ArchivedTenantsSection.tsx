import { useState } from "react";
import { ArchiveRestore, Download, FileDown, ScrollText } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { buildTenantLedger, fmtCurrency, paidUpToDetails, todayISO } from "@/lib/calculations";
import { buildLedgerPdf, ledgerFileName, LEDGER_SOURCE_LABELS } from "@/lib/ledgerPdf";
import { downloadCsv } from "@/lib/csv";
import type { Tenant } from "@/lib/types";

/**
 * Tenants archived out of the Rental Hub, on the property's Tenancy tab: each with its final
 * balance, a live "View ledger" (always current, unlike the PDF snapshot filed at archive time,
 * which sits under "Lease & tenant documents"), and "Restore to Rental Hub".
 */
export function ArchivedTenantsSection({
  propertyId,
  propertyAddress,
}: {
  propertyId: string;
  propertyAddress: string;
}) {
  const { state, restoreTenant } = useStore();
  const [viewing, setViewing] = useState<Tenant | null>(null);
  const archived = state.tenants
    .filter((t) => t.propertyId === propertyId && t.archivedAt)
    .sort((a, b) => (b.archivedAt ?? "").localeCompare(a.archivedAt ?? ""));

  if (archived.length === 0) return null;

  return (
    <div className="border-t pt-4">
      <div className="mb-2">
        <div className="text-sm font-medium">Past tenants (archived)</div>
        <div className="text-xs text-muted-foreground">
          Hidden from the Rental Hub. Their final rental ledger PDF is filed under Lease &amp;
          tenant documents below.
        </div>
      </div>
      <ul className="divide-y rounded-md border">
        {archived.map((t) => {
          const { total } = buildTenantLedger(t, state.ledger, state.invoices, state.rentChanges);
          return (
            <li key={t.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{t.name}</span>
                  <Badge variant="outline" className="text-[10px]">
                    Archived {t.archivedAt}
                  </Badge>
                </div>
                <div className="text-xs text-muted-foreground">
                  {t.leaseStart ?? "—"} → {t.vacatingDate || t.leaseExpiry || "—"} ·{" "}
                  {total > 0.005
                    ? `owes ${fmtCurrency(total)}`
                    : total < -0.005
                      ? `in credit ${fmtCurrency(-total)}`
                      : "settled"}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button size="sm" variant="outline" className="gap-1" onClick={() => setViewing(t)}>
                  <ScrollText className="h-3.5 w-3.5" /> View ledger
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1"
                  onClick={() => {
                    restoreTenant(t.id);
                    toast.success(`${t.name} is back in the Rental Hub`);
                  }}
                >
                  <ArchiveRestore className="h-3.5 w-3.5" /> Restore to Rental Hub
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      {viewing && (
        <ArchivedLedgerDialog
          tenant={viewing}
          propertyAddress={viewing.unitAddress || propertyAddress}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}

function ArchivedLedgerDialog({
  tenant,
  propertyAddress,
  onClose,
}: {
  tenant: Tenant;
  propertyAddress: string;
  onClose: () => void;
}) {
  const { state } = useStore();
  const { rows, total } = buildTenantLedger(
    tenant,
    state.ledger,
    state.invoices,
    state.rentChanges,
  );
  const paidUpTo = paidUpToDetails(tenant, state.ledger, state.rentChanges, state.invoices).date;

  const downloadPdf = () => {
    buildLedgerPdf({ tenant, propertyAddress, rows, total, paidUpTo }).save(ledgerFileName(tenant));
  };
  const downloadLedgerCsv = () => {
    downloadCsv(
      ledgerFileName(tenant, todayISO()).replace(/\.pdf$/, ".csv"),
      ["Date", "Description", "Debit", "Credit", "Balance", "Source"],
      rows.map((r) => [
        r.date,
        r.description,
        r.debit,
        r.credit,
        r.balance,
        r.source ? (LEDGER_SOURCE_LABELS[r.source] ?? r.source) : "",
      ]),
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Rental ledger — {tenant.name}</DialogTitle>
          <div className="text-xs text-muted-foreground">
            {propertyAddress} · closing balance{" "}
            <span className={total > 0.005 ? "text-destructive" : "text-emerald-600"}>
              {fmtCurrency(total)}
            </span>
          </div>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" className="gap-1" onClick={downloadPdf}>
            <FileDown className="h-3.5 w-3.5" /> PDF
          </Button>
          <Button size="sm" variant="outline" className="gap-1" onClick={downloadLedgerCsv}>
            <Download className="h-3.5 w-3.5" /> CSV
          </Button>
        </div>
        <ul className="divide-y rounded border text-sm">
          {rows.length === 0 && (
            <li className="p-4 text-center text-muted-foreground">No transactions.</li>
          )}
          {rows.map((r) => (
            <li
              key={r.id}
              className={"flex items-start gap-2 p-2 " + (r.isDue ? "bg-muted/30" : "")}
            >
              <div className="min-w-0 flex-1">
                <div>{r.description}</div>
                <div className="text-xs text-muted-foreground">{r.date}</div>
              </div>
              <div className="shrink-0 text-right">
                <div className={r.credit ? "text-emerald-600" : ""}>
                  {r.credit ? `+${fmtCurrency(r.credit)}` : r.debit ? fmtCurrency(r.debit) : ""}
                </div>
                <div
                  className={"text-xs " + (r.balance > 0 ? "text-destructive" : "text-emerald-600")}
                >
                  Bal {fmtCurrency(r.balance)}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
