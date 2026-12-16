import { useEffect, useMemo, useState, type ReactNode } from "react";
import { buildReminderViews, useImportLegacyReminders, type ReminderView } from "@/lib/dashboardReminders";
import { useStore } from "@/lib/store";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  ComposedChart,
  XAxis,
  YAxis,
  ResponsiveContainer,
} from "recharts";
import {
  AlertTriangle,
  CheckCircle2,
  Landmark,
  Wallet,
  TrendingUp,
  Activity as ActivityIcon,
  ShieldCheck,
} from "lucide-react";
import { BillDetailDialog } from "@/components/BillDetailDialog";
import { FyBillTracker } from "@/components/FyBillTracker";
import { buildFyBillTracker, effectiveBillSchedule, missingBillCount } from "@/lib/fyBillTracker";
import { ausFinancialYear, buildActivityFeed, daysUntil, fmtCurrency, billOwed, formatDateWithWeekday, todayISO } from "@/lib/calculations";
import {
  computeOverviewMetrics,
  computeCashflowSeries,
  computeBufferStatus,
  computeUpcomingRepayments,
  computeBufferDetails,
  computeInsuranceAlerts,
  computeLoanAlerts,
  computeRentHeatmap,
  computeValueDebtTrend,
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
import { DueInBadge } from "@/components/StatusBadges";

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

const CASHFLOW_CHART_CONFIG: ChartConfig = {
  income: { label: "Income", color: "var(--primary)" },
  expenses: { label: "Expenses", color: "var(--destructive)" },
};

const VALUE_DEBT_CHART_CONFIG: ChartConfig = {
  value: { label: "Value", color: "var(--primary)" },
  debt: { label: "Debt", color: "var(--muted-foreground)" },
};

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
  const [cashflowMonths, setCashflowMonths] = useState<6 | 12>(6);
  const [valueDebtRange, setValueDebtRange] = useState<"12M" | "5Y" | "10Y">("12M");
  const [repayWindow, setRepayWindow] = useState<7 | 14 | 30>(30);

  const metrics = computeOverviewMetrics(properties, loans, extraAssetsValue);
  const cashflow = computeCashflowSeries(ledger, expenses, loans, cashflowMonths);
  const bufferStatus = computeBufferStatus(buffers);
  const repayments = computeUpcomingRepayments(loans, properties, repayWindow);
  // The windowed "Upcoming repayments" list below only shows a loan once its next repayment
  // falls inside the selected 7/14/30-day window — a loan due in 45 days simply doesn't appear.
  // This persistent list always shows every active loan's actual next occurrence (a year-long
  // lookahead is enough to find one for any repayment frequency), independent of that filter.
  const nextRepaymentPerLoan = (() => {
    const seen = new Set<string>();
    return computeUpcomingRepayments(loans, properties, 366).items.filter((r) => {
      if (seen.has(r.loanId)) return false;
      seen.add(r.loanId);
      return true;
    });
  })();
  const bufferDetails = computeBufferDetails(buffers, expenses, assets, entities);
  const insuranceAlerts = computeInsuranceAlerts(properties, insurancePolicies);
  const heatmap = computeRentHeatmap(ledger);
  const valueDebtPoints = computeValueDebtTrend(
    properties,
    loans,
    valuationSnapshots,
    loanBalanceSnapshots,
    valueDebtRange,
  );

  const alerts: string[] = [
    ...insuranceAlerts.map((a) => a.label),
    ...computeLoanAlerts(loans, properties).map((a) => a.label),
  ];
  const singleProperty = showFyBills && properties.length === 1 ? properties[0] : null;
  if (singleProperty) {
    const fy = ausFinancialYear(todayISO());
    const missing = missingBillCount(
      buildFyBillTracker({
        schedule: effectiveBillSchedule(singleProperty, insurancePolicies, tenants),
        fy,
        bills,
        expenses,
        ledger,
        tenants,
      }),
    );
    if (missing > 0) {
      alerts.push(`${missing} bill${missing === 1 ? "" : "s"} missing for FY ${fy.slice(0, 4)}-${fy.slice(7, 9)} — see FY bills`);
    }
  }
  if (cashflow.netPerMonth < 0) alerts.push("Cashflow was negative last month");
  if (metrics.lvrPercent >= 80) alerts.push(`LVR is high at ${metrics.lvrPercent}%`);
  if (bufferStatus.worstPct !== null && bufferStatus.worstPct < 100) {
    alerts.push(
      `${bufferStatus.worstLabel} buffer is only ${Math.round(bufferStatus.worstPct)}% covered`,
    );
  }

  const narrative = `${greeting ?? scopeLabel} equity is ${metrics.equity >= 0 ? "at" : "down to"} ${fmtCurrency(metrics.equity)}${
    metrics.totalDebt === 0 ? " with no debt" : ` against ${fmtCurrency(metrics.totalDebt)} of debt`
  }${alerts.length === 0 ? ", and nothing needs your attention right now." : `, but ${alerts.length} thing${alerts.length === 1 ? "" : "s"} need${alerts.length === 1 ? "s" : ""} attention.`}`;

  const activityItems = buildActivityFeed({ expenses, ledger, properties, tenants });
  const upcomingBills = bills
    .filter((b) => b.status !== "Paid")
    .map((b) => ({ bill: b, days: daysUntil(b.dueDate) }))
    .sort((a, b) => a.days - b.days)
    .slice(0, 10);
  const propertyLookup = new Map(properties.map((p) => [p.id, p]));

  const chartData = valueDebtPoints.map((p, i) => {
    const lastActualIndex = valueDebtPoints.reduce(
      (acc, pt, idx) => (!pt.projected ? idx : acc),
      -1,
    );
    const showEst = p.projected || i === lastActualIndex;
    return {
      name: p.name,
      value: p.projected ? undefined : p.value,
      debt: p.projected ? undefined : p.debt,
      valueEst: showEst ? p.value : undefined,
      debtEst: showEst ? p.debt : undefined,
    };
  });
  const hasProjection = valueDebtPoints.some((p) => p.projected);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{scopeLabel} — Overview</h1>
        {headerRight}
      </div>

      {topSlot}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-1">
          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                {alerts.length === 0 ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                )}
                Status update
              </div>
              <div className="text-sm text-muted-foreground">{narrative}</div>
              {alerts.length > 0 && (
                <div className="space-y-1.5 border-t pt-2">
                  {alerts.map((a, i) => (
                    <div key={i} className="flex items-start gap-2 text-xs">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-500" />
                      <span>{a}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <ReminderBoard properties={properties} tenants={tenants} />

          <Card>
            <CardHeader className="pb-0">
              <Tabs defaultValue="activity">
                <TabsList>
                  <TabsTrigger value="activity">Activity</TabsTrigger>
                  <TabsTrigger value="bills">Upcoming bills</TabsTrigger>
                </TabsList>
                <TabsContent value="activity">
                  <div className="space-y-2 py-2 text-sm">
                    {activityItems.length === 0 && (
                      <div className="text-xs text-muted-foreground">
                        Nothing yet — activity shows up here as it happens.
                      </div>
                    )}
                    {activityItems.map((item) => {
                      const days = Math.abs(daysUntil(item.date));
                      const rel = days === 0 ? "Today" : `${days}d ago`;
                      return (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="min-w-0 flex-1">{item.label}</span>
                          <span className="flex shrink-0 items-center gap-2">
                            {item.amount !== undefined && (
                              <span
                                className={
                                  item.amount < 0 ? "text-destructive" : "text-emerald-600"
                                }
                              >
                                {item.amount < 0 ? "−" : "+"}
                                {fmtCurrency(Math.abs(item.amount))}
                              </span>
                            )}
                            <span className="text-muted-foreground">{rel}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </TabsContent>
                <TabsContent value="bills">
                  <div className="space-y-2 py-2 text-sm">
                    {upcomingBills.length === 0 && (
                      <div className="text-xs text-muted-foreground">No unpaid bills on file.</div>
                    )}
                    {upcomingBills.map(({ bill }) => {
                      const property = propertyLookup.get(bill.propertyId ?? "");
                      return (
                        <BillDetailDialog
                          key={bill.id}
                          bill={bill}
                          propertyLabel={property?.address ?? "Property"}
                          trigger={
                            <button
                              type="button"
                              className="flex w-full items-center justify-between gap-2 rounded border p-2 text-left text-xs transition-colors hover:bg-muted/50"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium">{bill.billType} — {fmtCurrency(billOwed(bill))}</span>
                                <span className="text-muted-foreground">{property?.address ?? "Property"}</span>
                              </span>
                              <Badge variant="outline" className="shrink-0">
                                Due {formatDateWithWeekday(bill.dueDate)}
                              </Badge>
                            </button>
                          }
                        />
                      );
                    })}
                  </div>
                </TabsContent>
              </Tabs>
            </CardHeader>
            <CardContent />
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-2">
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

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Cashflow</CardTitle>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant={cashflowMonths === 6 ? "secondary" : "ghost"}
                  className="h-7 px-2 text-xs"
                  onClick={() => setCashflowMonths(6)}
                >
                  6M
                </Button>
                <Button
                  size="sm"
                  variant={cashflowMonths === 12 ? "secondary" : "ghost"}
                  className="h-7 px-2 text-xs"
                  onClick={() => setCashflowMonths(12)}
                >
                  12M
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <ChartContainer className="h-[200px] w-full" config={CASHFLOW_CHART_CONFIG}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={cashflow.months}>
                    <defs>
                      <linearGradient id="ov-income" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-income)" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="var(--color-income)" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="ov-expenses" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-expenses)" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="var(--color-expenses)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} />
                    <YAxis tickLine={false} axisLine={false} fontSize={12} width={60} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Area
                      type="monotone"
                      dataKey="income"
                      stroke="var(--color-income)"
                      fill="url(#ov-income)"
                    />
                    <Area
                      type="monotone"
                      dataKey="expenses"
                      stroke="var(--color-expenses)"
                      fill="url(#ov-expenses)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </ChartContainer>
              <div className="grid grid-cols-3 gap-2 border-t pt-3 text-xs sm:grid-cols-4">
                <div>
                  <div className="text-muted-foreground">Net / mo</div>
                  <div
                    className={`font-medium ${cashflow.netPerMonth < 0 ? "text-destructive" : "text-emerald-600"}`}
                  >
                    {cashflow.netPerMonth < 0 ? "−" : "+"}
                    {fmtCurrency(Math.abs(cashflow.netPerMonth))}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Money in</div>
                  <div className="font-medium">{fmtCurrency(cashflow.moneyIn)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Money out</div>
                  <div className="font-medium">{fmtCurrency(cashflow.moneyOut)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Projected</div>
                  <div
                    className={`font-medium ${cashflow.projected < 0 ? "text-destructive" : "text-emerald-600"}`}
                  >
                    {cashflow.projected < 0 ? "−" : "+"}
                    {fmtCurrency(Math.abs(cashflow.projected))}
                  </div>
                </div>
              </div>
              <div className="space-y-2 border-t pt-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Landmark className="h-3 w-3" /> Upcoming repayments
                  </span>
                  <div className="flex gap-1">
                    {([7, 14, 30] as const).map((d) => (
                      <Button
                        key={d}
                        size="sm"
                        variant={repayWindow === d ? "secondary" : "ghost"}
                        className="h-6 px-2 text-[11px]"
                        onClick={() => setRepayWindow(d)}
                      >
                        {d}d
                      </Button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-muted-foreground">Due</div>
                    <div className="font-medium">{fmtCurrency(repayments.dueTotal)}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Available</div>
                    <div className="font-medium">{fmtCurrency(repayments.availableTotal)}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Shortfall</div>
                    <div className={`font-medium ${repayments.shortfallTotal > 0 ? "text-destructive" : "text-emerald-600"}`}>
                      {repayments.shortfallTotal > 0 ? "−" : ""}
                      {fmtCurrency(repayments.shortfallTotal)}
                    </div>
                  </div>
                </div>
                {repayments.items.length === 0 ? (
                  <div className="text-xs text-muted-foreground">No repayments due in this window.</div>
                ) : (
                  <div className="space-y-1.5">
                    {repayments.items.map((r, i) => (
                      <div
                        key={`${r.loanId}-${r.dueDate}-${i}`}
                        className={`rounded-md border p-2 text-xs ${r.shortfall ? "border-destructive/40 bg-destructive/5" : ""}`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium">
                            {r.bankName}
                            {r.accountNumber ? ` ····${r.accountNumber.slice(-4)}` : ""}
                          </span>
                          {r.shortfall && (
                            <span className="flex items-center gap-1 text-destructive">
                              <AlertTriangle className="h-3 w-3" /> Shortfall
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-muted-foreground">
                          <span>
                            {r.propertyLabel} · {r.repaymentFrequency} · {r.dueDate}
                          </span>
                          <span className="font-medium text-foreground">{fmtCurrency(r.amount)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {nextRepaymentPerLoan.length > 0 && !singleProperty && (
                <div className="space-y-2 border-t pt-3">
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Landmark className="h-3 w-3" /> Next repayment per loan
                  </span>
                  <div className="space-y-1.5">
                    {nextRepaymentPerLoan.map((r) => (
                      <div key={r.loanId} className="flex items-center justify-between gap-2 rounded-md border p-2 text-xs">
                        <span className="min-w-0 font-medium">
                          {r.bankName}
                          {r.accountNumber ? ` ····${r.accountNumber.slice(-4)}` : ""}
                          <span className="ml-1 font-normal text-muted-foreground">
                            · {r.propertyLabel} · {r.repaymentFrequency}
                          </span>
                          <span className="mt-0.5 block font-normal text-muted-foreground">
                            <span className={r.isDirectDebit ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}>
                              {r.isDirectDebit ? "Direct debit" : "Manual payment"}
                            </span>
                            {r.linkedBankAccount ? ` · from ${r.linkedBankAccount}` : ""}
                          </span>
                        </span>
                        <span className="text-right">
                          <span className="font-medium">{r.dueDate}</span>
                          <span className="ml-1 text-muted-foreground">{fmtCurrency(r.amount)}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {buffers.length > 0 && (
                <div className="space-y-2 border-t pt-3">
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
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-base">Value vs debt</CardTitle>
                {hasProjection && (
                  <div className="text-xs text-muted-foreground">Dashed years are estimated</div>
                )}
              </div>
              <div className="flex gap-1">
                {(["12M", "5Y", "10Y"] as const).map((r) => (
                  <Button
                    key={r}
                    size="sm"
                    variant={valueDebtRange === r ? "secondary" : "ghost"}
                    className="h-7 px-2 text-xs"
                    onClick={() => setValueDebtRange(r)}
                  >
                    {r}
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              <ChartContainer className="h-[220px] w-full" config={VALUE_DEBT_CHART_CONFIG}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData}>
                    <defs>
                      <linearGradient id="ov-value" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-value)" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="var(--color-value)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} />
                    <YAxis tickLine={false} axisLine={false} fontSize={12} width={60} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke="var(--color-value)"
                      fill="url(#ov-value)"
                      connectNulls={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="valueEst"
                      stroke="var(--color-value)"
                      strokeDasharray="4 4"
                      fill="url(#ov-value)"
                      connectNulls
                    />
                    <Line
                      type="monotone"
                      dataKey="debt"
                      stroke="var(--color-debt)"
                      dot={false}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="debtEst"
                      stroke="var(--color-debt)"
                      strokeDasharray="4 4"
                      dot={false}
                      connectNulls
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </ChartContainer>
            </CardContent>
          </Card>
        </div>
      </div>

      <RentReceivedHeatmap cells={heatmap} />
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

const MONTH_LABELS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

function RentReceivedHeatmap({
  cells,
}: {
  cells: { year: number; month: number; amount: number }[];
}) {
  const years = Array.from(new Set(cells.map((c) => c.year))).sort((a, b) => a - b);
  const total = cells.reduce((s, c) => s + c.amount, 0);
  const max = Math.max(1, ...cells.map((c) => c.amount));

  const shade = (amount: number) => {
    if (amount <= 0) return "bg-muted";
    const ratio = amount / max;
    if (ratio > 0.75) return "bg-emerald-600";
    if (ratio > 0.5) return "bg-emerald-500";
    if (ratio > 0.25) return "bg-emerald-300";
    return "bg-emerald-100";
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base flex items-center gap-2">
          <ActivityIcon className="h-4 w-4 text-muted-foreground" />
          Rent received
        </CardTitle>
        <span className="text-xs text-muted-foreground">
          {fmtCurrency(total)} · last {years.length} years
        </span>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <div className="min-w-[420px] space-y-1">
            <div className="grid grid-cols-[2.5rem_repeat(12,1fr)] gap-1 text-[10px] text-muted-foreground">
              <span />
              {MONTH_LABELS.map((m, i) => (
                <span key={i} className="text-center">
                  {m}
                </span>
              ))}
            </div>
            {years.map((year) => (
              <div key={year} className="grid grid-cols-[2.5rem_repeat(12,1fr)] gap-1">
                <span className="text-[10px] text-muted-foreground">{year}</span>
                {Array.from({ length: 12 }, (_, m) =>
                  cells.find((c) => c.year === year && c.month === m),
                ).map((cell, m) => (
                  <div
                    key={m}
                    title={
                      cell && cell.amount > 0
                        ? `${MONTH_LABELS[m]} ${year}: ${fmtCurrency(cell.amount)}`
                        : undefined
                    }
                    className={`aspect-square rounded-sm ${shade(cell?.amount ?? 0)}`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
