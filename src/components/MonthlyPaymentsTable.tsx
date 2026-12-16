import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRightLeft, ChevronLeft, ChevronRight, ClipboardList, Pencil } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { BillDetailDialog } from "@/components/BillDetailDialog";
import { AddTransactionDialog } from "@/components/AddTransactionDialog";
import { QuickLoanEditDialog } from "@/components/QuickLoanEditDialog";
import { DocButton, RechargeLine, STATE_CLASS, money, shortDate } from "@/components/FyBillTracker";
import {
  invoiceStatusMap,
  matchRechargeInvoices,
  slotDocuments,
  slotRecharge,
  type RechargeInfo,
} from "@/lib/trackerRecharge";
import { BILL_LINE_LABEL } from "@/lib/fyBillTracker";
import { todayISO } from "@/lib/calculations";
import { propertyLabel } from "@/lib/format";
import {
  buildMonthlyPayments,
  shiftMonth,
  type BillCell,
  type LoanCell,
  type PaymentEvent,
  type RentCell,
} from "@/lib/monthlyPayments";
import type {
  Expense,
  InsurancePolicy,
  LedgerEntry,
  Loan,
  LoanStatement,
  Property,
  PropertyBill,
  RentChange,
  Tenant,
  TenantInvoice,
} from "@/lib/types";

/** Where one bill/payment stands with the tenant (see slotRecharge) — undefined for nothing to say. */
type RechargeFor = (e: PaymentEvent, billType: string, property: Property) => RechargeInfo | undefined;

/** Puts the paperclip (open the bill / agent statement) in the corner of a pill when it has one. */
function WithDocs({ e, children }: { e: PaymentEvent; children: React.ReactNode }) {
  const docs = slotDocuments({ bills: e.bill ? [e.bill] : [], expenses: e.expense ? [e.expense] : [] });
  if (docs.length === 0) return <>{children}</>;
  return (
    <div className="relative [&_.pill]:pr-6">
      {children}
      <DocButton docs={docs} />
    </div>
  );
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthTitle = (m: string) => `${MONTH_NAMES[parseInt(m.slice(5, 7), 10) - 1]} ${m.slice(0, 4)}`;
const last4 = (s?: string) => (s ? ` ····${s.slice(-4)}` : "");

function Pill({ state, children, title }: { state: PaymentEvent["state"]; children: React.ReactNode; title?: string }) {
  return (
    <span className={`pill block w-full rounded border px-1.5 py-1 text-left leading-tight ${STATE_CLASS[state]}`} title={title}>
      {children}
    </span>
  );
}

function eventText(e: PaymentEvent): string {
  switch (e.state) {
    case "paid":
      return `Paid ${money(e.amount)}${e.paidDate ? ` · ${shortDate(e.paidDate)}` : ""}`;
    case "due":
      return `Due ${shortDate(e.date)} · ${money(e.amount)}`;
    case "overdue":
      return `Overdue ${shortDate(e.date)} · ${money(e.amount)}`;
    case "missing":
      return "Bill missing";
    default:
      return shortDate(e.date);
  }
}

function BillCellView({
  cell,
  property,
  billType,
  rechargeFor,
}: {
  cell?: BillCell;
  property: Property;
  billType: string;
  rechargeFor: RechargeFor;
}) {
  if (!cell) return <span className="text-muted-foreground">—</span>;
  if (cell.status !== "expected") {
    return <Pill state="na">{cell.status === "not_taken" ? "Not taken" : "N/A"}</Pill>;
  }
  return (
    <div className="space-y-1">
      {cell.thisMonth.map((e, i) =>
        e.bill ? (
          <WithDocs key={e.bill.id} e={e}>
            <BillDetailDialog
              bill={e.bill}
              propertyLabel={propertyLabel(property)}
              trigger={
                <button type="button" className="block w-full transition-opacity hover:opacity-80">
                  <Pill state={e.state} title={e.label}>
                    {e.label ? <span className="block text-[10px] opacity-70">{e.label}</span> : null}
                    {eventText(e)}
                    <RechargeLine info={rechargeFor(e, billType, property)} />
                  </Pill>
                </button>
              }
            />
          </WithDocs>
        ) : e.expense ? (
          <WithDocs key={e.expense.id} e={e}>
            <AddTransactionDialog
              expense={e.expense}
              trigger={
                <button type="button" className="block w-full transition-opacity hover:opacity-80">
                  <Pill state={e.state} title={e.label}>
                    {eventText(e)}
                    <RechargeLine info={rechargeFor(e, billType, property)} />
                  </Pill>
                </button>
              }
            />
          </WithDocs>
        ) : (
          <Pill key={i} state={e.state} title={e.label}>
            {eventText(e)}
          </Pill>
        ),
      )}
      {cell.thisMonth.length === 0 && (
        <span className="block text-muted-foreground">
          {cell.next ? `Next ${shortDate(cell.next.date)}${cell.next.amount ? ` · ${money(cell.next.amount)}` : ""}` : "Nothing due"}
        </span>
      )}
      {cell.missedEarlier.length > 0 && (
        <span
          className="flex items-center gap-1 font-medium text-destructive"
          title={cell.missedEarlier.map((e) => `${e.state === "missing" ? `Missing: ${e.label}` : `Overdue: due ${e.date}`}`).join("\n")}
        >
          <AlertTriangle className="h-3 w-3" /> {cell.missedEarlier.length} missed earlier
        </span>
      )}
    </div>
  );
}

function OtherBillsView({
  events,
  property,
  rechargeFor,
}: {
  events: PaymentEvent[];
  property: Property;
  rechargeFor: RechargeFor;
}) {
  if (events.length === 0) return <span className="text-muted-foreground">None</span>;
  return (
    <div className="space-y-1">
      {events.map((e) =>
        e.bill ? (
          <WithDocs key={e.bill.id} e={e}>
            <BillDetailDialog
              bill={e.bill}
              propertyLabel={propertyLabel(property)}
              trigger={
                <button type="button" className="block w-full transition-opacity hover:opacity-80">
                  <Pill state={e.state} title={e.label}>
                    <span className="block truncate text-[10px] opacity-70">{e.label}</span>
                    {eventText(e)}
                    <RechargeLine info={rechargeFor(e, e.bill.billType, property)} />
                  </Pill>
                </button>
              }
            />
          </WithDocs>
        ) : null,
      )}
    </div>
  );
}

function loanText(c: LoanCell): string {
  const s = c.slot;
  switch (s.state) {
    case "paid":
      return `Paid ${money(s.amount)} · ${shortDate(s.date)}`;
    case "unconfirmed":
      return `${shortDate(s.date)} · ${money(s.amount)} · unconfirmed`;
    case "due":
    case "upcoming":
      return `${shortDate(s.date)} · ${money(s.amount ?? s.expected)}`;
    default:
      return c.next ? `Next ${shortDate(c.next.date)} · ${money(c.next.amount)}` : "—";
  }
}

function LoansCellView({ loans, property }: { loans: LoanCell[]; property: Property }) {
  const [editing, setEditing] = useState<LoanCell["loan"] | null>(null);
  if (loans.length === 0) return <span className="text-muted-foreground">No loan</span>;
  return (
    <div className="space-y-1.5">
      {editing && (
        <QuickLoanEditDialog
          key={editing.id}
          loan={editing}
          propertyLabel={propertyLabel(property)}
          open
          onOpenChange={(o) => !o && setEditing(null)}
        />
      )}
      {loans.map((c) => (
        <div key={c.loan.id} className="group relative space-y-0.5">
          <button
            type="button"
            onClick={() => setEditing(c.loan)}
            className="absolute right-0.5 top-0.5 z-[1] rounded p-0.5 text-muted-foreground opacity-60 hover:bg-muted hover:opacity-100 group-hover:opacity-100"
            aria-label={`Edit ${c.loan.bankName} repayment`}
            title="Edit repayment amount, date, direct debit and account"
          >
            <Pencil className="h-3 w-3" />
          </button>
          <Pill
            state={c.slot.state === "na" ? "upcoming" : c.slot.state}
            title={c.slot.state === "unconfirmed" ? "No loan statement on file for this month yet — upload the statement (or record the repayment on the loan) to confirm it" : undefined}
          >
            <span className="block text-[10px] opacity-70">
              {c.loan.bankName}
              {last4(c.loan.accountNumber)}
            </span>
            {loanText(c)}
          </Pill>
          <span className="block leading-tight text-muted-foreground">
            <span className="font-medium text-foreground/80">
              {c.loan.isDirectDebit ? "Direct debit" : "Manual transfer"}
            </span>
            {c.loan.linkedBankAccount ? ` · ${c.loan.linkedBankAccount}` : " · account not set"}
          </span>
          {c.unconfirmedEarlier > 0 && (
            <span className="block text-muted-foreground" title="No loan statement on file for this month yet — upload the statement (or record the repayment on the loan) to confirm it">
              {c.unconfirmedEarlier} earlier unconfirmed
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function RentCellsView({ cells }: { cells: RentCell[] }) {
  if (cells.length === 0) return <Pill state="na">N/A</Pill>;
  return (
    <div className="space-y-1">
      {cells.map((c, i) => (
        <div key={i}>
          {c.dwelling && (
            <span className={`block text-[10px] ${c.unassigned ? "italic text-muted-foreground" : "text-muted-foreground"}`}>{c.dwelling}</span>
          )}
          <RentCellView cell={c} />
        </div>
      ))}
    </div>
  );
}

function RentCellView({ cell }: { cell: RentCell }) {
  if (cell.status !== "expected" || !cell.slot) return <Pill state="na">N/A</Pill>;
  const s = cell.slot;
  const text =
    s.state === "paid"
      ? `Received ${money(s.amount)}`
      : s.state === "part"
        ? `Part ${money(s.amount)} of ${money(s.expected)}`
        : s.state === "missing"
          ? `None received · ${money(s.expected)}`
          : s.state === "na"
            ? "No tenant"
            : `Expect ${money(s.expected)}`;
  const docs = slotDocuments(s);
  if (docs.length === 0) return <Pill state={s.state}>{text}</Pill>;
  return (
    <div className="relative [&_.pill]:pr-6">
      <Pill state={s.state}>{text}</Pill>
      <DocButton docs={docs} />
    </div>
  );
}

export function MonthlyPaymentsTable(props: {
  properties: Property[];
  bills: PropertyBill[];
  expenses: Expense[];
  ledger: LedgerEntry[];
  tenants: Tenant[];
  loans: Loan[];
  loanStatements: LoanStatement[];
  insurancePolicies: InsurancePolicy[];
  /** Tenant invoices, so recharged bills can show whether the tenant has been invoiced and paid. */
  invoices?: TenantInvoice[];
  rentChanges?: RentChange[];
}) {
  const [month, setMonth] = useState(() => todayISO().slice(0, 7));
  const data = buildMonthlyPayments({ ...props, month });
  const { bills, expenses, tenants, ledger, invoices = [], rentChanges = [] } = props;
  const matched = useMemo(() => matchRechargeInvoices(bills, expenses, invoices), [bills, expenses, invoices]);
  const statuses = useMemo(
    () => invoiceStatusMap(tenants, ledger, invoices, rentChanges),
    [tenants, ledger, invoices, rentChanges],
  );
  const rechargeFor: RechargeFor = (e, billType, property) =>
    slotRecharge(e.bill ? [e.bill] : [], e.expense ? [e.expense] : [], matched, statuses, {
      isWater: billType === "Water",
      hasTenant: tenants.some((t) => t.propertyId === property.id),
    });
  if (data.rows.length === 0) return null;
  const { summary } = data;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <ClipboardList className="h-4 w-4" /> Monthly payments
        </CardTitle>
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" className="h-8 w-8" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[8.5rem] text-center text-sm font-medium">{monthTitle(month)}</span>
          <Button size="icon" variant="outline" className="h-8 w-8" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-3 gap-2 text-xs">
          <div className="rounded-md border p-2">
            <div className="text-muted-foreground">Still to pay</div>
            <div className="text-sm font-semibold">{money(summary.dueAmount)}</div>
            <div className="text-muted-foreground">{summary.dueCount} item{summary.dueCount === 1 ? "" : "s"}</div>
          </div>
          <div className="rounded-md border p-2">
            <div className="text-muted-foreground">Paid</div>
            <div className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{money(summary.paidAmount)}</div>
            <div className="text-muted-foreground">
              {summary.paidCount} item{summary.paidCount === 1 ? "" : "s"}
              {summary.unconfirmedCount > 0 ? ` · ${summary.unconfirmedCount} unconfirmed (${money(summary.unconfirmedAmount)})` : ""}
            </div>
          </div>
          <div className={`rounded-md border p-2 ${summary.attention > 0 ? "border-destructive/50 bg-destructive/5" : ""}`}>
            <div className="text-muted-foreground">Missed / overdue</div>
            <div className={`text-sm font-semibold ${summary.attention > 0 ? "text-destructive" : ""}`}>{summary.attention}</div>
            <div className="text-muted-foreground">{summary.attention > 0 ? "see ⚠ below" : "all clear"}</div>
          </div>
        </div>

        {data.transfers.length > 0 && (
          <div className="space-y-2 rounded-md border p-3">
            <div className="flex items-center gap-1.5 text-sm font-medium">
              <ArrowRightLeft className="h-4 w-4" /> Manual transfers for loans this month
            </div>
            {data.transfers.map((g) => (
              <div key={g.account} className="space-y-1 text-xs">
                <div className="flex flex-wrap justify-between gap-x-2 font-medium">
                  <span>From: {g.account}</span>
                  <span>{money(g.total)}</span>
                </div>
                {g.items.map((i) => (
                  <div key={i.loan.id} className="flex flex-wrap justify-between gap-x-2 pl-3 text-muted-foreground">
                    <span>
                      {propertyLabel(i.property)} · {i.loan.bankName}
                      {last4(i.loan.accountNumber)}
                    </span>
                    <span className={i.done ? "text-emerald-700 dark:text-emerald-400" : ""}>
                      {shortDate(i.date)} · {money(i.amount)}
                      {i.done ? " · recorded" : ""}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <table className="w-full min-w-[1100px] border-separate border-spacing-0 text-xs">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="sticky left-0 z-10 w-36 border-b bg-card py-2 pr-2 font-medium">Property</th>
                <th className="w-56 border-b px-2 py-2 font-medium">Loan repayments</th>
                {data.billColumns.map((t) => (
                  <th key={t} className="border-b px-2 py-2 font-medium">
                    {BILL_LINE_LABEL[t]}
                  </th>
                ))}
                <th className="w-48 border-b px-2 py-2 font-medium">Other bills</th>
                <th className="border-b px-2 py-2 font-medium">Rent</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.property.id} className="align-top">
                  <td className="sticky left-0 z-10 border-b bg-card py-2 pr-2">
                    {r.property.assetId ? (
                      <Link
                        to="/assets/$assetId"
                        params={{ assetId: r.property.assetId }}
                        search={{ section: "overview" }}
                        className="font-medium hover:underline"
                      >
                        {propertyLabel(r.property)}
                      </Link>
                    ) : (
                      <span className="font-medium">{propertyLabel(r.property)}</span>
                    )}
                    {r.attention > 0 && (
                      <span className="mt-0.5 flex items-center gap-1 text-destructive">
                        <AlertTriangle className="h-3 w-3" /> {r.attention} to check
                      </span>
                    )}
                  </td>
                  <td className="border-b px-2 py-2">
                    <LoansCellView loans={r.loans} property={r.property} />
                  </td>
                  {data.billColumns.map((t) => (
                    <td key={t} className="border-b px-2 py-2">
                      <BillCellView cell={r.bills[t]} property={r.property} billType={t} rechargeFor={rechargeFor} />
                    </td>
                  ))}
                  <td className="border-b px-2 py-2">
                    <OtherBillsView events={r.otherBills} property={r.property} rechargeFor={rechargeFor} />
                  </td>
                  <td className="border-b px-2 py-2">
                    <RentCellsView cells={r.rent} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          Bills show what falls due in {monthTitle(month)} (or the next one); ⚠ flags a bill missing or overdue earlier
          this financial year. A loan repayment shows "unconfirmed" once its date has passed until a loan statement (or a
          recorded repayment) confirms it. Water bills also show whether the tenant has been invoiced for usage and paid; 📎 opens the bill or agent
          statement. Open a property for its full FY bills view.
        </p>
      </CardContent>
    </Card>
  );
}
