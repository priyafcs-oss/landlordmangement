import { useMemo, useState, type ReactNode } from "react";
import { buildReminderViews, useImportLegacyReminders, type ReminderView } from "@/lib/dashboardReminders";
import { useStore } from "@/lib/store";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Landmark,
  Wallet,
  TrendingUp,
  ShieldCheck,
} from "lucide-react";
import { FyBillTracker } from "@/components/FyBillTracker";
import { fmtCurrency, formatDateWithWeekday, todayISO } from "@/lib/calculations";
import {
  computeOverviewMetrics,
  computeCashflowSeries,
  computeBufferStatus,
  computeBufferDetails,
} from "@/lib/overview";
import type {
  Property,
  Loan,
  Expense,
  LedgerEntry,
  PropertyBill,
  CashBuffer,
  InsurancePolicy,
  ValuationSnapshot,
  LoanBalanceSnapshot,
  AiIntakeProposal,
  Tenant,
  Asset,
  Entity,
} from "@/lib/types";

export interface OverviewSectionProps {
  scopeLabel: string;
  greeting?: string;
  properties: Property[];
  loans: Loan[];
  expenses: Expense[];
  ledger: LedgerEntry[];
  bills: PropertyBill[];
  insurancePolicies: InsurancePolicy[];
  buffers: CashBuffer[];
  valuationSnapshots: ValuationSnapshot[];
  loanBalanceSnapshots: LoanBalanceSnapshot[];
  aiProposals: AiIntakeProposal[];
  tenants: Tenant[];
  assets: Asset[];
  entities: Entity[];
  extraAssetsValue?: number;
  headerRight?: ReactNode;
  /** Property Overview page only: show the FY bills tracker (and its "bills missing" alert). */
  showFyBills?: boolean;
  /** Rendered full-width straight under the heading (the Dashboard's monthly payments table). */
  topSlot?: ReactNode;
}

export function OverviewSection({
  scopeLabel,
  greeting,
  properties,
  loans,
  expenses,
  ledger,
  bills,
  insurancePolicies,
  buffers,
  valuationSnapshots,
  loanBalanceSnapshots,
  aiProposals,
  tenants,
  assets,
  entities,
  extraAssetsValue = 0,
  headerRight,
  showFyBills = false,
  topSlot,
}: OverviewSectionProps) {

  const metrics = computeOverviewMetrics(properties, loans, extraAssetsValue);
  const cashflow = computeCashflowSeries(ledger, expenses, loans, 6);
  const bufferStatus = computeBufferStatus(buffers);
  const bufferDetails = computeBufferDetails(buffers, expenses, assets, entities);
  const singleProperty = showFyBills && properties.length === 1 ? properties[0] : null;


  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{scopeLabel} — Overview</h1>
        {headerRight}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricTile
          icon={<Landmark className="h-4 w-4" />}
          label="Portfolio Value"
          value={fmtCurrency(metrics.totalValue)}
        />
        <MetricTile
          icon={<Wallet className="h-4 w-4" />}
          label="Total Debt"
          value={fmtCurrency(metrics.totalDebt)}
        />
        <MetricTile
          icon={<TrendingUp className="h-4 w-4" />}
          label="Equity"
          value={fmtCurrency(metrics.equity)}
          highlight
        />
        <MetricTile
          icon={<Wallet className="h-4 w-4" />}
          label="Cashflow / mo"
          value={`${cashflow.netPerMonth < 0 ? "−" : "+"}${fmtCurrency(Math.abs(cashflow.netPerMonth))}`}
          highlight={cashflow.netPerMonth >= 0}
          negative={cashflow.netPerMonth < 0}
        />
      </div>

      {metrics.totalValue > 0 && (
        <div className="rounded-md border p-3">
          <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
            <span>Debt {metrics.lvrPercent}%</span>
            <span>LVR {metrics.lvrPercent}%</span>
            <span>Equity {100 - metrics.lvrPercent}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-200">
            <div className="h-full bg-amber-500" style={{ width: `${metrics.lvrPercent}%` }} />
          </div>
          {metrics.totalOffset > 0 && (
            <div className="mt-2 text-xs text-muted-foreground">
              Offset balance:{" "}
              <span className="font-medium text-foreground">
                {fmtCurrency(metrics.totalOffset)}
              </span>{" "}
              — already reducing the interest on the debt above.
            </div>
          )}
        </div>
      )}

      <ReminderBoard properties={properties} tenants={tenants} />

      {topSlot}

      {singleProperty && (
        <FyBillTracker
          property={singleProperty}
          bills={bills}
          expenses={expenses}
          ledger={ledger}
          tenants={tenants}
          insurancePolicies={insurancePolicies}
          loans={loans}
        />
      )}

      {buffers.length > 0 && (
        <Card>
          <CardContent className="p-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <ShieldCheck className="h-3 w-3" /> Cash buffer
                    </span>
                    <span
                      className={bufferStatus.fullyCovered ? "text-emerald-600" : "text-amber-600"}
                    >
                      {bufferStatus.fullyCovered
                        ? "Fully covered"
                        : `${Math.round(bufferStatus.worstPct ?? 0)}% covered`}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full ${bufferStatus.fullyCovered ? "bg-emerald-500" : "bg-amber-500"}`}
                      style={{ width: `${Math.min(100, bufferStatus.worstPct ?? 100)}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-muted-foreground">Required</div>
                      <div className="font-medium">{fmtCurrency(bufferDetails.totalRequired)}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Available</div>
                      <div className="font-medium">{fmtCurrency(bufferDetails.totalAvailable)}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Shortfall</div>
                      <div className={`font-medium ${bufferDetails.totalShortfall > 0 ? "text-destructive" : "text-emerald-600"}`}>
                        {bufferDetails.totalShortfall > 0 ? "−" : ""}
                        {fmtCurrency(bufferDetails.totalShortfall)}
                      </div>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {bufferDetails.items.map((b) => (
                      <div key={b.id} className="rounded-md border p-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1 font-medium">
                            <ShieldCheck className="h-3 w-3" /> {b.label}
                          </span>
                          <span className="text-muted-foreground">{b.target ? `${fmtCurrency(b.target)} required` : "—"}</span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className={`h-full ${
                              (b.coveredPercent ?? 0) >= 100 ? "bg-emerald-500" : (b.coveredPercent ?? 0) >= 50 ? "bg-amber-500" : "bg-destructive"
                            }`}
                            style={{ width: `${Math.min(100, b.coveredPercent ?? 0)}%` }}
                          />
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-muted-foreground">
                          <span>
                            {b.monthsCovered !== undefined ? `${b.monthsCovered.toFixed(1)} of ${b.targetMonths ?? "?"} mo` : "—"}
                          </span>
                          <span>{b.coveredPercent !== undefined ? `${b.coveredPercent}%` : ""}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ReminderBoard({ properties, tenants }: { properties: Property[]; tenants: Tenant[] }) {
  const { state, addReminder, updateReminder, deleteReminder, setInvoiceReminder } = useStore();
  useImportLegacyReminders();
  const [filter, setFilter] = useState<"open" | "completed" | "all">("open");
  const [draft, setDraft] = useState({ title: "", propertyId: "", tenantId: "", dueDate: todayISO() });

  const propertyLabelMap = useMemo(() => new Map(properties.map((p) => [p.id, p.address])), [properties]);
  const tenantLabelMap = useMemo(() => new Map(tenants.map((t) => [t.id, t.name])), [tenants]);

  const allItems = useMemo(
    () => buildReminderViews(state),
    [state.reminders, state.tenants, state.ledger, state.invoices, state.rentChanges],
  );
  const visibleItems = useMemo(
    () =>
      allItems
        .filter((item) => (filter === "open" ? !item.completed : filter === "completed" ? item.completed : true))
        .sort((a, b) => {
          if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
          return (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31");
        }),
    [filter, allItems],
  );

  const addManual = () => {
    if (!draft.title.trim()) return;
    addReminder({
      source: "manual",
      title: draft.title.trim(),
      propertyId: draft.propertyId || null,
      tenantId: draft.tenantId || null,
      dueDate: draft.dueDate || null,
      invoiceId: null,
      completed: false,
      dismissed: false,
    });
    setDraft({ title: "", propertyId: "", tenantId: "", dueDate: todayISO() });
  };

  const toggle = (item: ReminderView) => {
    if (item.kind === "manual") updateReminder(item.id, { completed: !item.completed });
    else setInvoiceReminder(item.id, { completed: !item.completed });
  };

  const remove = (item: ReminderView) => {
    // An invoice reminder is dismissed, not deleted — the invoice itself (a real charge on the
    // tenant's account) stays; only the reminder stops showing, for good.
    if (item.kind === "manual") deleteReminder(item.id);
    else setInvoiceReminder(item.id, { dismissed: true });
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">Reminders</CardTitle>
          <div className="flex gap-1">
            {(["open", "completed", "all"] as const).map((option) => (
              <Button
                key={option}
                size="sm"
                variant={filter === option ? "secondary" : "ghost"}
                className="h-7 px-2 text-[11px]"
                onClick={() => setFilter(option)}
              >
                {option === "open" ? "Open" : option === "completed" ? "Completed" : "All"}
              </Button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 rounded-md border p-2 text-xs">
          <input
            className="rounded border bg-background px-2 py-1.5"
            value={draft.title}
            onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
            placeholder="Add a manual reminder"
          />
          <div className="grid gap-2 sm:grid-cols-3">
            <select
              value={draft.propertyId}
              onChange={(e) => setDraft((prev) => ({ ...prev, propertyId: e.target.value, tenantId: "" }))}
              className="rounded border bg-background px-2 py-1.5"
            >
              <option value="">Property</option>
              {properties.map((property) => (
                <option key={property.id} value={property.id}>{property.address}</option>
              ))}
            </select>
            <select
              value={draft.tenantId}
              onChange={(e) => setDraft((prev) => ({ ...prev, tenantId: e.target.value }))}
              className="rounded border bg-background px-2 py-1.5"
              disabled={!draft.propertyId}
            >
              <option value="">Tenant</option>
              {tenants
                .filter((tenant) => !draft.propertyId || tenant.propertyId === draft.propertyId)
                .map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
                ))}
            </select>
            <input
              type="date"
              value={draft.dueDate}
              onChange={(e) => setDraft((prev) => ({ ...prev, dueDate: e.target.value || todayISO() }))}
              className="rounded border bg-background px-2 py-1.5"
            />
          </div>
          <div className="flex justify-end">
            <Button size="sm" onClick={addManual}>Add reminder</Button>
          </div>
        </div>

        {visibleItems.length === 0 ? (
          <div className="text-xs text-muted-foreground">No reminders in this view.</div>
        ) : (
          <div className="space-y-2">
            {visibleItems.map((item) => (
              <div
                key={item.key}
                className={`flex items-start justify-between gap-2 rounded border p-2 text-xs ${item.completed ? "bg-muted/50 opacity-70" : "bg-background"}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`font-medium ${item.completed ? "line-through" : ""}`}>{item.title}</span>
                    {item.paid ? (
                      <Badge variant="secondary">Paid</Badge>
                    ) : item.completed ? (
                      <Badge variant="secondary">Done</Badge>
                    ) : (
                      <Badge variant="outline">Open</Badge>
                    )}
                    {item.kind === "invoice" && item.amount != null && (
                      <span className="text-muted-foreground">{fmtCurrency(item.amount)} invoice</span>
                    )}
                  </div>
                  <div className="mt-1 text-muted-foreground">
                    {item.propertyId ? propertyLabelMap.get(item.propertyId) ?? "Property" : "No property"}
                    {item.tenantId && <span> · {tenantLabelMap.get(item.tenantId) ?? "Tenant"}</span>}
                  </div>
                  {item.dueDate && <div className="mt-1 text-muted-foreground">Due {formatDateWithWeekday(item.dueDate)}</div>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {!item.paid && (
                    <Button size="sm" variant="outline" className="h-7 px-2" onClick={() => toggle(item)}>
                      {item.completed ? "Re-open" : "Done"}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2"
                    title={item.kind === "invoice" ? "Hide this reminder — the invoice itself is kept" : undefined}
                    onClick={() => remove(item)}
                  >
                    {item.kind === "invoice" ? "Dismiss" : "Delete"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function MetricTile({
  icon,
  label,
  value,
  highlight,
  negative,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  highlight?: boolean;
  negative?: boolean;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {icon}
          {label}
        </div>
        <div
          className={
            "mt-2 text-xl font-semibold tracking-tight " +
            (negative ? "text-destructive" : highlight ? "text-emerald-600" : "")
          }
        >
          {value}
        </div>
      </CardContent>
    </Card>
  );
}
