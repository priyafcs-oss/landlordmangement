import type {
  BillScheduleType,
  Expense,
  InsurancePolicy,
  LedgerEntry,
  Loan,
  LoanStatement,
  Property,
  PropertyBill,
  Tenant,
} from "@/lib/types";
import { ausFinancialYear, billOwed, isBillOverdue, todayISO } from "@/lib/calculations";
import {
  buildFyBillTracker,
  buildLoanTrackerRows,
  effectiveBillSchedule,
  type SlotState,
  type TrackerRow,
  type TrackerSlot,
} from "@/lib/fyBillTracker";

/** One dated thing on a bill line — a bill/instalment, a payment recorded without a bill, or a
 * period that ended with nothing on file. */
export interface PaymentEvent {
  state: SlotState;
  /** Due date for a bill, paid date for a payment without a bill, period end for a missing one. */
  date: string;
  amount?: number;
  paidDate?: string;
  bill?: PropertyBill;
  /** A payment recorded as a transaction with no bill (e.g. paid by the agent off a statement). */
  expense?: Expense;
  label?: string;
}

export interface BillCell {
  status: "expected" | "not_applicable" | "not_taken";
  /** What falls in the chosen month. */
  thisMonth: PaymentEvent[];
  /** The next one after the month, when nothing falls in it. */
  next?: PaymentEvent;
  /** Bills missing or overdue earlier in the FY. */
  missedEarlier: PaymentEvent[];
}

export interface LoanCell {
  loan: Loan;
  /** This month's slot from the loan's FY row (state paid/auto/missing/due/upcoming/na). */
  slot: TrackerSlot;
  /** Next scheduled repayment from today (shown when nothing falls in the month). */
  next?: { date: string; amount: number };
  /** Earlier months this FY whose repayment has no statement on file yet. */
  unconfirmedEarlier: number;
}

export interface RentCell {
  status: "expected" | "not_applicable" | "not_taken";
  slot?: TrackerSlot;
  /** Which dwelling, on a multi-dwelling property. */
  dwelling?: string;
  unassigned?: boolean;
}

export interface MonthlyPaymentsRow {
  property: Property;
  loans: LoanCell[];
  bills: Partial<Record<BillScheduleType, BillCell>>;
  /** One per dwelling on a multi-dwelling property, otherwise one. */
  rent: RentCell[];
  /** Bills not covered by a column — any type this property doesn't track (electricity, gas,
   * repairs invoices, "Other"...) due this month, plus unpaid ones from earlier now overdue. */
  otherBills: PaymentEvent[];
  attention: number;
}

export interface TransferGroup {
  account: string;
  items: { property: Property; loan: Loan; date: string; amount: number; done: boolean }[];
  total: number;
}

export interface MonthlyPayments {
  month: string; // YYYY-MM
  rows: MonthlyPaymentsRow[];
  /** Bill columns to show, in order — only types some property expects. */
  billColumns: BillScheduleType[];
  transfers: TransferGroup[];
  summary: {
    dueCount: number;
    dueAmount: number;
    paidCount: number;
    paidAmount: number;
    /** Loan repayments whose date has passed with no statement yet — neither paid nor missed. */
    unconfirmedCount: number;
    unconfirmedAmount: number;
    attention: number;
  };
}

const COLUMN_ORDER: BillScheduleType[] = ["Council Rates", "Water", "Land Tax", "Insurance", "Strata", "Electricity", "Gas", "Other"];
const ALWAYS: BillScheduleType[] = ["Council Rates", "Water", "Land Tax", "Insurance"];

export function monthRange(month: string): { start: string; end: string } {
  const y = parseInt(month.slice(0, 4), 10);
  const m = parseInt(month.slice(5, 7), 10);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, "0")}` };
}

export function shiftMonth(month: string, n: number): string {
  const y = parseInt(month.slice(0, 4), 10);
  const m0 = parseInt(month.slice(5, 7), 10) - 1 + n;
  const yy = y + Math.floor(m0 / 12);
  const mm = (((m0 % 12) + 12) % 12) + 1;
  return `${yy}-${String(mm).padStart(2, "0")}`;
}

function billEvent(b: PropertyBill, today: string): PaymentEvent {
  if (b.status === "Paid") return { state: "paid", date: b.dueDate, amount: b.paidAmount ?? b.amount, paidDate: b.paidDate, bill: b, label: b.label };
  return { state: isBillOverdue(b, today) ? "overdue" : "due", date: b.dueDate, amount: billOwed(b), bill: b, label: b.label };
}

/** Every dated event on a bill line this FY, in date order. */
function lineEvents(row: TrackerRow, today: string): PaymentEvent[] {
  const out: PaymentEvent[] = [];
  const seen = new Set<string>();
  for (const s of row.slots) {
    for (const b of s.bills) {
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      out.push(billEvent(b, today));
    }
    for (const e of s.expenses) {
      const d = e.paidDate ?? e.date;
      out.push({ state: "paid", date: d, paidDate: d, amount: e.cost, label: e.itemName, expense: e });
    }
    if (s.state === "missing") out.push({ state: "missing", date: s.end, label: s.label });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function billCell(row: TrackerRow, month: string, today: string): BillCell {
  if (row.line.status !== "expected") return { status: row.line.status, thisMonth: [], missedEarlier: [] };
  const { start, end } = monthRange(month);
  const events = lineEvents(row, today);
  const thisMonth = events.filter((e) => e.date >= start && e.date <= end && e.state !== "missing");
  // A period that ends inside the chosen month with nothing on file is "missing" for that month.
  const missingNow = events.filter((e) => e.state === "missing" && e.date >= start && e.date <= end);
  const missedEarlier = events.filter((e) => e.date < start && (e.state === "missing" || e.state === "overdue"));
  const next = thisMonth.length || missingNow.length ? undefined : events.find((e) => e.date > end && e.state !== "missing");
  return { status: "expected", thisMonth: [...thisMonth, ...missingNow], next, missedEarlier };
}

export function buildMonthlyPayments(params: {
  properties: Property[];
  bills: PropertyBill[];
  expenses: Expense[];
  ledger: LedgerEntry[];
  tenants: Tenant[];
  loans: Loan[];
  loanStatements: LoanStatement[];
  insurancePolicies: InsurancePolicy[];
  month: string;
  today?: string;
}): MonthlyPayments {
  const { month, today = todayISO() } = params;
  const { start, end } = monthRange(month);
  const fy = ausFinancialYear(start);
  const used = new Set<BillScheduleType>(ALWAYS);
  const transfers = new Map<string, TransferGroup>();
  const summary = { dueCount: 0, dueAmount: 0, paidCount: 0, paidAmount: 0, unconfirmedCount: 0, unconfirmedAmount: 0, attention: 0 };

  const rows = params.properties
    .filter((p) => !p.saleDate)
    .map((property): MonthlyPaymentsRow => {
      const tenants = params.tenants.filter((t) => t.propertyId === property.id);
      const tenantIds = new Set(tenants.map((t) => t.id));
      const policies = params.insurancePolicies.filter((i) => i.propertyId === property.id);
      const schedule = effectiveBillSchedule(property, policies, tenants, today);
      const tracker = buildFyBillTracker({
        schedule,
        fy,
        bills: params.bills.filter((b) => b.propertyId === property.id),
        expenses: params.expenses.filter((e) => e.propertyId === property.id),
        ledger: params.ledger.filter((l) => tenantIds.has(l.tenantId)),
        tenants,
        units: property.units ?? [],
        today,
      });
      let attention = 0;

      const bills: MonthlyPaymentsRow["bills"] = {};
      const rent: RentCell[] = [];
      for (const row of tracker) {
        if (row.line.type === "Rent") {
          const cell: RentCell = {
            status: row.line.status,
            slot: row.slots.find((s) => s.start === start),
            dwelling: row.dwelling?.label,
            unassigned: row.dwelling?.unassigned,
          };
          rent.push(cell);
          if (cell.slot?.state === "missing") attention++;
          continue;
        }
        if (row.line.status === "expected") used.add(row.line.type);
        const cell = billCell(row, month, today);
        bills[row.line.type] = cell;
        attention += cell.missedEarlier.length;
        for (const e of cell.thisMonth) {
          if (e.state === "paid") {
            summary.paidCount++;
            summary.paidAmount += e.amount ?? 0;
          } else if (e.state === "due" || e.state === "overdue") {
            summary.dueCount++;
            summary.dueAmount += e.amount ?? 0;
            if (e.state === "overdue") attention++;
          } else if (e.state === "missing") attention++;
        }
      }

      // Anything not covered by one of this property's tracked bill columns.
      const tracked = new Set(schedule.filter((l) => l.status === "expected" && l.type !== "Rent").map((l) => l.type));
      const otherBills = params.bills
        .filter((b) => b.propertyId === property.id && !tracked.has(b.billType))
        .filter((b) => (b.dueDate >= start && b.dueDate <= end) || (b.dueDate < start && billOwed(b) > 0.005))
        .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))
        .map((b) => ({ ...billEvent(b, today), label: b.providerName ? `${b.billType} · ${b.providerName}` : b.label ? `${b.billType} · ${b.label}` : b.billType }));
      for (const e of otherBills) {
        if (e.state === "paid") {
          summary.paidCount++;
          summary.paidAmount += e.amount ?? 0;
        } else {
          summary.dueCount++;
          summary.dueAmount += e.amount ?? 0;
          if (e.state === "overdue") attention++;
        }
      }

      const loanRows = buildLoanTrackerRows({
        loans: params.loans.filter((l) => l.propertyId === property.id),
        statements: params.loanStatements,
        fy,
        today,
      });
      const loans = loanRows.map((r): LoanCell => {
        const slot = r.slots.find((s) => s.start === start) ?? r.slots[0];
        const unconfirmedEarlier = r.slots.filter((s) => s.end < start && s.state === "unconfirmed").length;
        if (slot.state === "paid") {
          summary.paidCount++;
          summary.paidAmount += slot.amount ?? 0;
        } else if (slot.state === "unconfirmed") {
          summary.unconfirmedCount++;
          summary.unconfirmedAmount += slot.amount ?? 0;
        } else if (slot.state === "due" || slot.state === "upcoming") {
          summary.dueCount++;
          summary.dueAmount += slot.amount ?? slot.expected ?? 0;
        }
        if (!r.loan.isDirectDebit && slot.state !== "na" && slot.date && slot.date >= start && slot.date <= end) {
          const account = r.loan.linkedBankAccount?.trim() || "Paying account not set";
          const g = transfers.get(account) ?? { account, items: [], total: 0 };
          const amount = slot.state === "paid" ? (slot.amount ?? 0) : (slot.expected ?? 0);
          g.items.push({ property, loan: r.loan, date: slot.date, amount, done: slot.state === "paid" });
          g.total += amount;
          transfers.set(account, g);
        }
        return { loan: r.loan, slot, next: r.next, unconfirmedEarlier };
      });

      summary.attention += attention;
      return { property, loans, bills, rent, otherBills, attention };
    });

  return {
    month,
    rows,
    billColumns: COLUMN_ORDER.filter((t) => used.has(t)),
    transfers: [...transfers.values()].sort((a, b) => b.total - a.total),
    summary,
  };
}
