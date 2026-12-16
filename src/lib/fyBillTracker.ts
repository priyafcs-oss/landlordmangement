import type {
  BillScheduleFrequency,
  BillScheduleLine,
  BillScheduleType,
  Expense,
  InsurancePolicy,
  LedgerEntry,
  Loan,
  LoanStatement,
  Property,
  PropertyBill,
  PropertyUnit,
  Tenant,
} from "@/lib/types";
import { billOwed, fyRange, isBillOverdue, todayISO } from "@/lib/calculations";
import { rentPayments, rentPerPeriod } from "@/lib/tenancy";
import { perRepaymentAmount, repaymentAnchor } from "@/lib/overview";

/** Expense categories that count as a payment for each tracked bill line — for bills paid without
 * a bill record (land tax paid by hand, water deducted on an agent statement). */
const EXPENSE_CATEGORIES_FOR: Partial<Record<BillScheduleType, string[]>> = {
  "Council Rates": ["Council Rates"],
  "Land Tax": ["Land Tax"],
  Water: ["Water Charges"],
  Insurance: ["Insurance"],
  Strata: ["Strata Levies", "Body Corporate Fees"],
  Electricity: ["Electricity"],
  Gas: ["Gas"],
};

export const BILL_LINE_LABEL: Record<BillScheduleType, string> = {
  "Council Rates": "Council rates",
  "Land Tax": "Land tax",
  Water: "Water",
  Insurance: "Insurance",
  Strata: "Strata",
  Electricity: "Electricity",
  Gas: "Gas",
  Other: "Other",
  Rent: "Rent income",
};

/** unconfirmed = a loan repayment date that has passed with no loan statement on file yet —
 * neutral, whether it's a direct debit or a manual transfer. */
export type SlotState = "paid" | "part" | "due" | "overdue" | "missing" | "upcoming" | "na" | "unconfirmed";

export interface TrackerSlot {
  key: string;
  /** "Q1", "Jul", "FY" */
  label: string;
  start: string;
  end: string;
  state: SlotState;
  /** Paid/received amount for paid & part, amount still owed for due/overdue. */
  amount?: number;
  /** Expected for this slot (rent, or a line with an expected yearly amount). */
  expected?: number;
  /** Paid date for paid, due date for due/overdue. */
  date?: string;
  bills: PropertyBill[];
  expenses: Expense[];
  /** Rent slots: the rent payments counted here (so their agent statements can be opened). */
  ledger?: LedgerEntry[];
  /** Everything already paid in this slot — set even while part of it is still due. */
  paid?: number;
  /** Covered by one payment for the whole year, made in an earlier slot. */
  coveredByAnnual?: boolean;
}

export interface TrackerRow {
  line: BillScheduleLine;
  label: string;
  /** Rent on a multi-dwelling property is tracked per dwelling — which one this row is. */
  dwelling?: { id?: string; label: string; unassigned?: boolean };
  slots: TrackerSlot[];
  paidTotal: number;
  owedTotal: number;
  expectedTotal?: number;
  missingCount: number;
}

/** What a property is assumed to have when nothing has been set up yet. */
export function defaultBillSchedule(
  property: Pick<Property, "strataLevyFrequency">,
  insurancePolicies: Pick<InsurancePolicy, "premiumFrequency" | "premium" | "coverEnd">[],
  tenants: Pick<Tenant, "id">[],
  today = todayISO(),
): BillScheduleLine[] {
  const policy =
    insurancePolicies.find((p) => !p.coverEnd || p.coverEnd >= today) ?? insurancePolicies[0];
  const insuranceFreq: BillScheduleFrequency =
    policy?.premiumFrequency === "Monthly"
      ? "Monthly"
      : policy?.premiumFrequency === "Quarterly"
        ? "Quarterly"
        : "Annual";
  const insuranceYearly =
    policy?.premium && policy.premium > 0
      ? policy.premium * (insuranceFreq === "Monthly" ? 12 : insuranceFreq === "Quarterly" ? 4 : 1)
      : undefined;
  const lines: BillScheduleLine[] = [
    { type: "Council Rates", status: "expected", frequency: "Quarterly" },
    { type: "Land Tax", status: "expected", frequency: "Annual" },
    { type: "Water", status: "expected", frequency: "Quarterly" },
    { type: "Insurance", status: "expected", frequency: insuranceFreq, expectedAmount: insuranceYearly },
  ];
  if (property.strataLevyFrequency) {
    lines.push({
      type: "Strata",
      status: "expected",
      frequency: property.strataLevyFrequency === "Annually" ? "Annual" : "Quarterly",
    });
  }
  lines.push({
    type: "Rent",
    status: tenants.length === 0 ? "not_applicable" : "expected",
    frequency: "Monthly",
  });
  return lines;
}

export function effectiveBillSchedule(
  property: Pick<Property, "billSchedule" | "strataLevyFrequency" | "occupancyType">,
  insurancePolicies: Pick<InsurancePolicy, "premiumFrequency" | "premium" | "coverEnd">[],
  tenants: Pick<Tenant, "id">[],
  today = todayISO(),
): BillScheduleLine[] {
  return property.billSchedule && property.billSchedule.length > 0
    ? property.billSchedule
    : defaultBillSchedule(property, insurancePolicies, tenants, today);
}

const pad = (n: number) => String(n).padStart(2, "0");
const lastDayOf = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m = 1..12
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The FY split into 1, 4 or 12 windows, in order from July. */
export function fyWindows(fy: string, frequency: BillScheduleFrequency) {
  const { start, end } = fyRange(fy);
  if (frequency === "Annual") return [{ key: "FY", label: "FY", start, end }];
  const startYear = parseInt(start.slice(0, 4), 10);
  const step = frequency === "Quarterly" ? 3 : 1;
  const out: { key: string; label: string; start: string; end: string }[] = [];
  for (let i = 0; i < 12; i += step) {
    const m0 = ((6 + i) % 12) + 1; // 7..12, 1..6
    const y0 = m0 >= 7 ? startYear : startYear + 1;
    const m1 = m0 + step - 1;
    const label =
      frequency === "Quarterly"
        ? `Q${i / 3 + 1} ${MONTHS[m0 - 1]}–${MONTHS[m1 - 1]}`
        : MONTHS[m0 - 1];
    out.push({
      key: `${y0}-${pad(m0)}`,
      label,
      start: `${y0}-${pad(m0)}-01`,
      end: `${y0}-${pad(m1)}-${pad(lastDayOf(y0, m1))}`,
    });
  }
  return out;
}

const addDaysISO = (iso: string, n: number) =>
  new Date(Date.parse(iso.slice(0, 10) + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

function paidAmountOf(b: PropertyBill): number {
  if (b.status === "Paid") return b.paidAmount ?? b.amount;
  if (b.status === "Partial") return b.paidAmount ?? 0;
  return 0;
}

/** One payment that clearly covers the whole year — a bill/expense whose period spans ~a year, or
 * one at least 90% of the line's expected yearly amount. */
function coversWholeYear(
  item: { amount: number; periodStart?: string; periodEnd?: string },
  line: BillScheduleLine,
): boolean {
  if (item.periodStart && item.periodEnd && daysBetween(item.periodStart, item.periodEnd) >= 300) return true;
  return !!line.expectedAmount && line.expectedAmount > 0 && item.amount >= 0.9 * line.expectedAmount;
}

function billRow(
  line: BillScheduleLine,
  fy: string,
  bills: PropertyBill[],
  expenses: Expense[],
  today: string,
): TrackerSlot[] {
  const { start: fyStart, end: fyEnd } = fyRange(fy);
  const linked = new Set(bills.map((b) => b.linkedExpenseId).filter(Boolean) as string[]);
  const typeBills = bills.filter((b) => b.billType === line.type);
  const inFy = typeBills.filter((b) => b.dueDate >= fyStart && b.dueDate <= fyEnd);
  // A yearly bill paid by instalments is one assessment even when its plan runs across 30 June
  // (NSW land tax is a calendar-year tax — e.g. 9 instalments Apr–Dec): keep the whole plan
  // together, so every instalment shows, not just the ones due inside this FY.
  const groups = new Set(inFy.map((b) => b.billGroupId).filter(Boolean) as string[]);
  const lineBills =
    line.frequency === "Annual"
      ? typeBills
          .filter((b) => (b.dueDate >= fyStart && b.dueDate <= fyEnd) || (!!b.billGroupId && groups.has(b.billGroupId)))
          .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))
      : inFy;
  const cats = EXPENSE_CATEGORIES_FOR[line.type] ?? [];
  const lineExpenses = expenses.filter((e) => {
    const d = e.paidDate ?? e.date;
    return (
      !linked.has(e.id) &&
      e.direction !== "Income" &&
      cats.includes(e.category ?? "") &&
      d >= fyStart &&
      d <= fyEnd
    );
  });

  const windows = fyWindows(fy, line.frequency);
  const perSlotExpected =
    line.expectedAmount && line.expectedAmount > 0 ? line.expectedAmount / windows.length : undefined;
  let annualPaidAt: string | null = null; // end of the window holding a whole-year payment

  return windows.map((w) => {
    const sb =
      windows.length === 1 ? lineBills : lineBills.filter((b) => b.dueDate >= w.start && b.dueDate <= w.end);
    const se = lineExpenses.filter((e) => {
      const d = e.paidDate ?? e.date;
      return d >= w.start && d <= w.end;
    });
    const slot: TrackerSlot = { ...w, state: "upcoming", bills: sb, expenses: se, expected: perSlotExpected };

    if (sb.length || se.length) {
      const owing = sb.filter((b) => billOwed(b) > 0.005);
      const paid = sb.reduce((s, b) => s + paidAmountOf(b), 0) + se.reduce((s, e) => s + e.cost, 0);
      slot.paid = paid;
      if (owing.length) {
        slot.state = owing.some((b) => isBillOverdue(b, today)) ? "overdue" : "due";
        slot.amount = owing.reduce((s, b) => s + billOwed(b), 0);
        slot.date = owing.map((b) => b.dueDate).sort()[0];
      } else {
        slot.state = "paid";
        slot.amount = paid;
        slot.date = [
          ...sb.map((b) => b.paidDate ?? b.dueDate),
          ...se.map((e) => e.paidDate ?? e.date),
        ].sort().at(-1);
      }
      if (
        windows.length > 1 &&
        [
          ...sb.map((b) => ({ amount: b.amount, periodStart: b.periodStart, periodEnd: b.periodEnd })),
          ...se.map((e) => ({ amount: e.cost, periodStart: e.periodStart, periodEnd: e.periodEnd })),
        ].some((i) => coversWholeYear(i, line))
      ) {
        annualPaidAt = w.end;
      }
      return slot;
    }
    if (annualPaidAt) {
      slot.state = "paid";
      slot.coveredByAnnual = true;
      return slot;
    }
    slot.state = w.end < today ? "missing" : "upcoming";
    return slot;
  });
}

/** Whether a tenant was renting during [start, end] — and for what share of those days. */
export interface TenancyPeriod {
  tenant: Tenant;
  start: string;
  end: string;
  /** The dwelling's id; "__shared__" on a single-dwelling property; "__none_<tenantId>" for a tenant
   * on a multi-dwelling property who hasn't been assigned a dwelling yet. */
  lane: string;
}

/** When each tenant actually rented. Each dwelling has one tenant at a time: a tenancy starts at
 * its lease start or, failing that, its first rent payment (old records often carry no dates), and
 * ends at its vacate/archive date or, failing that, the day before the next tenant on the same
 * dwelling moved in. On a multi-dwelling property, a tenant with no dwelling set is kept on a line of
 * their own rather than guessed into one. */
export function tenancyPeriods(
  tenants: Tenant[],
  ledger: LedgerEntry[],
  units: Pick<PropertyUnit, "id">[] = [],
): TenancyPeriod[] {
  const firstRent = new Map<string, string>();
  for (const e of ledger) {
    if (e.type !== "Rent Payment") continue;
    const first = firstRent.get(e.tenantId);
    if (!first || e.date < first) firstRent.set(e.tenantId, e.date);
  }
  const multi = units.length > 0;
  const byUnit = new Map<string, Tenant[]>();
  for (const t of tenants) {
    const k = t.unitId ? t.unitId : multi ? `__none_${t.id}` : "__shared__";
    byUnit.set(k, [...(byUnit.get(k) ?? []), t]);
  }
  const out: TenancyPeriod[] = [];
  for (const [lane, list] of byUnit) {
    const withStart = list
      .map((t) => ({ t, start: t.leaseStart || firstRent.get(t.id) || "0000-01-01" }))
      .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    withStart.forEach(({ t, start }, i) => {
      const own = t.vacatingDate || (t.archivedAt ? t.archivedAt.slice(0, 10) : undefined);
      const nextStart = withStart.slice(i + 1).find((n) => n.start > start)?.start;
      const handover = nextStart ? addDaysISO(nextStart, -1) : undefined;
      const end = [own, handover].filter(Boolean).sort()[0] ?? "9999-12-31";
      out.push({ tenant: t, start, end, lane });
    });
  }
  return out;
}

function shareOf(p: { start: string; end: string }, start: string, end: string): number {
  const from = p.start > start ? p.start : start;
  const to = p.end < end ? p.end : end;
  if (to < from) return 0;
  return (daysBetween(from, to) + 1) / (daysBetween(start, end) + 1);
}

/** A month counts as fully received from 88%: weekly or fortnightly rent puts 28 days' worth into
 * most 30/31-day months (and 35/42 days into the others), so 95% flagged a normal month as "part". */
const RENT_RECEIVED_THRESHOLD = 0.88;

/** The days a rent payment covers, read from an agent statement line such as
 * "Rent - Paid from 23/08/2026 to 17/10/2026 (Effective 17/10/2026)". Undefined when the line
 * doesn't say (manual / bank-feed entries) — those count on the day they were received. */
export function rentCoverage(e: Pick<LedgerEntry, "description">): { start: string; end: string } | undefined {
  const m = /paid\s+from\s+(\d{1,2})\/(\d{1,2})\/(\d{4})\s+to\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i.exec(e.description ?? "");
  if (!m) return undefined;
  const iso = (d: string, mo: string, y: string) => `${y}-${pad(parseInt(mo, 10))}-${pad(parseInt(d, 10))}`;
  const start = iso(m[1], m[2], m[3]);
  const end = iso(m[4], m[5], m[6]);
  if (Number.isNaN(Date.parse(start)) || Number.isNaN(Date.parse(end))) return undefined;
  const span = daysBetween(start, end);
  return span >= 0 && span <= 400 ? { start, end } : undefined;
}

const dayNum = (iso: string) => Math.round(Date.parse(iso.slice(0, 10) + "T00:00:00Z") / 86_400_000);

/** A rent payment laid out over the days it pays for, as [from, to) in day numbers (fractional —
 * a $300 payment at $85.71/day covers 3.5 days). */
interface RentSpan {
  entry: LedgerEntry;
  /** What this payment still counts for — its credit, less any later refund netted against it. */
  amount: number;
  from: number;
  to: number;
  /** Days before this (the lease start) never count — working back from the paid-up date, money
   * that wasn't rent (a bond paid in as a "payment", say) would otherwise land before the tenancy. */
  floor?: number;
}

/** Where each rent payment's days fall, so rent counts in the months it pays for:
 *  - an agent statement line says so ("Paid from 23/08/2026 to 17/10/2026");
 *  - other payments (manual / bank feed, "Payment received (14 days)") are laid end to end
 *    backwards from the tenant's paid-up date at their daily rent — the same arithmetic as the
 *    Rental Hub's "paid up to", so the latest payment covers the days just before that date;
 *  - with no paid-up date or rent on file, a payment counts on the day it was received. */
export function rentSpans(payments: LedgerEntry[], tenants: Tenant[]): RentSpan[] {
  const out: RentSpan[] = [];
  const byTenant = new Map<string, LedgerEntry[]>();
  const net = netRentRefunds(payments);
  for (const e of payments) {
    const amount = net.get(e) ?? 0;
    if (!(amount > 0.005)) continue;
    const cover = rentCoverage(e);
    if (cover) {
      out.push({ entry: e, amount, from: dayNum(cover.start), to: dayNum(cover.end) + 1 });
      continue;
    }
    byTenant.set(e.tenantId, [...(byTenant.get(e.tenantId) ?? []), e]);
  }
  for (const [tenantId, list] of byTenant) {
    const t = tenants.find((x) => x.id === tenantId);
    const daily = t ? rentPerPeriod(t.rentAmount || 0, t.rentFrequency, "Yearly") / 365 : 0;
    if (!t?.paidUpToDate || !(daily > 0)) {
      for (const e of list) out.push({ entry: e, amount: net.get(e) ?? e.credit, from: dayNum(e.date), to: dayNum(e.date) + 1 });
      continue;
    }
    let to = dayNum(t.paidUpToDate) + 1;
    const floor = t.leaseStart ? dayNum(t.leaseStart) : undefined;
    const newestFirst = [...list].sort((a, b) =>
      a.date !== b.date ? (a.date < b.date ? 1 : -1) : (a.created_at ?? "") < (b.created_at ?? "") ? 1 : -1,
    );
    for (const e of newestFirst) {
      const amount = net.get(e) ?? e.credit;
      const from = to - amount / daily;
      out.push({ entry: e, amount, from, to, floor });
      to = from;
    }
  }
  return out;
}

/** Each rent payment's amount once refunds are taken off. A refund (a negative credit — "Refund
 * Rent" on an agent statement) cancels the tenant's latest payments on or before it, newest first:
 * a tenant who paid $1,350 and had it refunded the same day counts for nothing, rather than the
 * tracker showing the rent as received. Refund entries themselves come back as 0. */
function netRentRefunds(payments: LedgerEntry[]): Map<LedgerEntry, number> {
  const out = new Map<LedgerEntry, number>();
  for (const e of payments) out.set(e, Math.max(0, e.credit));
  const newestFirst = [...payments].sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? 1 : -1) : (a.created_at ?? "") < (b.created_at ?? "") ? 1 : -1,
  );
  for (const refund of payments) {
    let left = -refund.credit;
    if (!(left > 0)) continue;
    for (const e of newestFirst) {
      if (left <= 0.005) break;
      if (e.tenantId !== refund.tenantId || e.date > refund.date) continue;
      const have = out.get(e) ?? 0;
      if (have <= 0) continue;
      const take = Math.min(have, left);
      out.set(e, have - take);
      left -= take;
    }
  }
  return out;
}

/** How much of a payment's span falls in [start, end] (inclusive ISO dates). */
function spanShareIn(sp: RentSpan, start: string, end: string): number {
  const lo = Math.max(sp.from, sp.floor ?? -Infinity, dayNum(start));
  const hi = Math.min(sp.to, dayNum(end) + 1);
  if (hi <= lo) return 0;
  return sp.amount * ((hi - lo) / (sp.to - sp.from));
}

function rentRow(fy: string, ledger: LedgerEntry[], periods: TenancyPeriod[], today: string): TrackerSlot[] {
  const tenants = periods.map((p) => p.tenant);
  const spans = rentSpans(rentPayments(ledger, tenants), tenants);
  return fyWindows(fy, "Monthly").map((w) => {
    const expected = periods.reduce(
      (s, p) => s + rentPerPeriod(p.tenant.rentAmount || 0, p.tenant.rentFrequency, "Monthly") * shareOf(p, w.start, w.end),
      0,
    );
    const inWindow = spans.filter((sp) => spanShareIn(sp, w.start, w.end) > 0.005);
    const entries = inWindow.map((sp) => sp.entry);
    const received = Math.round(inWindow.reduce((s, sp) => s + spanShareIn(sp, w.start, w.end), 0) * 100) / 100;
    const slot: TrackerSlot = {
      ...w,
      state: "upcoming",
      bills: [],
      expenses: [],
      ledger: entries,
      expected: Math.round(expected * 100) / 100,
      amount: received,
      date: entries.map((e) => e.date).sort().at(-1),
    };
    if (received > 0.005) slot.state = expected > 0 && received < expected * RENT_RECEIVED_THRESHOLD ? "part" : "paid";
    else if (expected < 0.005) slot.state = "na";
    else slot.state = w.end < today ? "missing" : "upcoming";
    return slot;
  });
}

export function buildFyBillTracker(params: {
  schedule: BillScheduleLine[];
  fy: string;
  bills: PropertyBill[];
  expenses: Expense[];
  ledger: LedgerEntry[];
  tenants: Tenant[];
  /** The property's dwellings — rent gets one row per dwelling when there's more than one. */
  units?: PropertyUnit[];
  today?: string;
}): TrackerRow[] {
  const { schedule, fy, bills, expenses, ledger, tenants, units = [], today = todayISO() } = params;
  const { start, end } = fyRange(fy);
  const periods = tenancyPeriods(tenants, ledger, units);
  const rentLanes = (): { slots: TrackerSlot[]; dwelling?: TrackerRow["dwelling"] }[] => {
    if (units.length === 0) return [{ slots: rentRow(fy, ledger, periods, today) }];
    const lanes: { slots: TrackerSlot[]; dwelling?: TrackerRow["dwelling"] }[] = units.map((u) => ({
      slots: rentRow(fy, ledger, periods.filter((p) => p.lane === u.id), today),
      dwelling: { id: u.id, label: u.label || u.address || "Dwelling" },
    }));
    // Tenants with no dwelling set who rented during this FY — each on a line of their own.
    for (const p of periods) {
      if (!p.lane.startsWith("__none_") || p.end < start || p.start > end) continue;
      lanes.push({
        slots: rentRow(fy, ledger, [p], today),
        dwelling: { label: `${p.tenant.name} (no dwelling set)`, unassigned: true },
      });
    }
    return lanes;
  };
  return schedule.flatMap((line) => {
    const variants: { slots: TrackerSlot[]; dwelling?: TrackerRow["dwelling"] }[] =
      line.status !== "expected"
        ? [{ slots: [{ key: "FY", label: "FY", start, end, state: "na", bills: [], expenses: [] }] }]
        : line.type === "Rent"
          ? rentLanes()
          : [{ slots: billRow(line, fy, bills, expenses, today) }];
    return variants.map(({ slots, dwelling }) => buildRow(line, slots, dwelling));
  });
}

function buildRow(line: BillScheduleLine, slots: TrackerSlot[], dwelling?: TrackerRow["dwelling"]): TrackerRow {
  {
    const sum = (pred: (s: TrackerSlot) => boolean) =>
      slots.filter(pred).reduce((acc, s) => acc + (s.amount ?? 0), 0);
    const rentExpected =
      line.type === "Rent" && line.status === "expected"
        ? slots.reduce((acc, s) => acc + (s.expected ?? 0), 0)
        : undefined;
    return {
      line,
      label: dwelling ? `${BILL_LINE_LABEL[line.type]} · ${dwelling.label}` : BILL_LINE_LABEL[line.type],
      dwelling,
      slots,
      paidTotal: slots.reduce(
        (acc, s) => acc + (s.paid ?? (s.state === "paid" || s.state === "part" ? (s.amount ?? 0) : 0)),
        0,
      ),
      owedTotal: sum((s) => s.state === "due" || s.state === "overdue"),
      expectedTotal: rentExpected ?? (line.status === "expected" ? line.expectedAmount : undefined),
      missingCount: slots.filter((s) => s.state === "missing").length,
    };
  }
}

/** Missing bills (not rent) across the tracker — for the Overview's status line. */
export function missingBillCount(rows: TrackerRow[]): number {
  return rows.filter((r) => r.line.type !== "Rent").reduce((s, r) => s + r.missingCount, 0);
}

export interface LoanTrackerRow {
  loan: Loan;
  slots: TrackerSlot[];
  /** Repayments recorded from loan statements this FY. */
  paidTotal: number;
  /** What the schedule says falls due this FY. */
  expectedTotal: number;
  perRepayment: number;
  /** The next scheduled repayment from today. */
  next?: { date: string; amount: number };
}

const addMonthsISO = (iso: string, n: number, day: number) => {
  const m0 = parseInt(iso.slice(5, 7), 10) - 1 + n;
  const y = parseInt(iso.slice(0, 4), 10) + Math.floor(m0 / 12);
  const m = (((m0 % 12) + 12) % 12) + 1;
  return `${y}-${pad(m)}-${pad(Math.min(day, lastDayOf(y, m)))}`;
};

/** Every scheduled repayment date of a loan within [start, end] — the schedule is anchored on the
 * next repayment date (or repayment day) and runs backwards as well as forwards from it. */
export function loanDueDates(
  loan: Pick<Loan, "nextRepaymentDate" | "dueDayOfMonth" | "repaymentFrequency">,
  start: string,
  end: string,
  today = todayISO(),
): string[] {
  const anchor = repaymentAnchor(loan, today);
  if (!anchor) return [];
  const out: string[] = [];
  if (!loan.repaymentFrequency || loan.repaymentFrequency === "Monthly") {
    const day = loan.dueDayOfMonth ?? parseInt(anchor.slice(8, 10), 10);
    for (let i = 0; i < 15; i++) {
      const d = addMonthsISO(start, i, day);
      if (d > end) break;
      if (d >= start) out.push(d);
    }
    return out;
  }
  const step = loan.repaymentFrequency === "Weekly" ? 7 : 14;
  const offset = Math.floor(daysBetween(anchor, start) / step);
  let d = addDaysISO(anchor, offset * step);
  for (let i = 0; d <= end && i < 80; i++, d = addDaysISO(d, step)) if (d >= start) out.push(d);
  return out;
}

/** One row per open loan: each month of the FY shows the repayment recorded from loan statements,
 * or — with none on file — the scheduled one (a past one is "unconfirmed" until a statement shows it). */
export function buildLoanTrackerRows(params: {
  loans: Loan[];
  statements: LoanStatement[];
  fy: string;
  today?: string;
}): LoanTrackerRow[] {
  const { loans, statements, fy, today = todayISO() } = params;
  return loans
    .filter((l) => l.status !== "Paid Off" && l.monthlyEmi > 0)
    .map((loan) => {
      const perRepayment = perRepaymentAmount(loan);
      // The same statement line is sometimes on file twice (a re-uploaded statement) — count each
      // date/amount once.
      const seen = new Set<string>();
      const repayments = statements
        .filter((s) => s.loanId === loan.id && (s.repaymentsMade ?? 0) > 0 && (s.periodEnd || s.periodStart))
        .map((s) => ({ date: (s.periodEnd || s.periodStart || "").slice(0, 10), amount: s.repaymentsMade ?? 0 }))
        .filter((r) => {
          const k = r.date + "|" + r.amount;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      let nextMarked = false;
      const slots = fyWindows(fy, "Monthly").map((w): TrackerSlot => {
        const due = loanDueDates(loan, w.start, w.end, today);
        const expected = due.length * perRepayment;
        const recorded = repayments.filter((r) => r.date >= w.start && r.date <= w.end);
        const slot: TrackerSlot = { ...w, state: "upcoming", bills: [], expenses: [], expected, date: due[0] };
        if (recorded.length) {
          slot.state = "paid";
          slot.amount = recorded.reduce((a, r) => a + r.amount, 0);
          slot.date = recorded.map((r) => r.date).sort().at(-1);
        } else if (!due.length) {
          slot.state = "na";
        } else if (due[due.length - 1] < today) {
          slot.state = "unconfirmed";
          slot.amount = expected;
        } else {
          slot.amount = expected;
          slot.date = due.find((d) => d >= today) ?? due[0];
          if (!nextMarked) {
            slot.state = "due";
            nextMarked = true;
          }
        }
        return slot;
      });
      const nextDate = loanDueDates(loan, today, addDaysISO(today, 400), today)[0];
      return {
        loan,
        slots,
        perRepayment,
        paidTotal: slots.filter((s) => s.state === "paid").reduce((a, s) => a + (s.amount ?? 0), 0),
        expectedTotal: slots.reduce((a, s) => a + (s.expected ?? 0), 0),
        next: nextDate ? { date: nextDate, amount: perRepayment } : undefined,
      };
    });
}
