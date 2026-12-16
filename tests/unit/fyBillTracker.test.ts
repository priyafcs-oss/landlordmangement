import { describe, expect, it } from "vitest";
import {
  buildFyBillTracker,
  defaultBillSchedule,
  fyWindows,
  missingBillCount,
} from "@/lib/fyBillTracker";
import type { BillScheduleLine, Expense, LedgerEntry, PropertyBill, Tenant } from "@/lib/types";

const TODAY = "2026-12-16"; // FY 2026-2027, Q2
const FY = "2026-2027";

const bill = (over: Partial<PropertyBill>) =>
  ({ id: Math.random().toString(36), propertyId: "p1", billType: "Council Rates", amount: 600, dueDate: "2026-08-31", status: "Unpaid", ...over }) as PropertyBill;
const expense = (over: Partial<Expense>) =>
  ({ id: Math.random().toString(36), propertyId: "p1", itemName: "x", cost: 100, date: "2026-09-01", category: "Land Tax", source: "manual", ...over }) as Expense;
const line = (over: Partial<BillScheduleLine>): BillScheduleLine => ({ type: "Council Rates", status: "expected", frequency: "Quarterly", ...over });

const run = (schedule: BillScheduleLine[], data: { bills?: PropertyBill[]; expenses?: Expense[]; ledger?: LedgerEntry[]; tenants?: Tenant[] } = {}) =>
  buildFyBillTracker({ schedule, fy: FY, bills: data.bills ?? [], expenses: data.expenses ?? [], ledger: data.ledger ?? [], tenants: data.tenants ?? [], today: TODAY });

describe("fyWindows", () => {
  it("splits the FY into July-first quarters and months", () => {
    const q = fyWindows(FY, "Quarterly");
    expect(q.map((w) => [w.start, w.end])).toEqual([
      ["2026-07-01", "2026-09-30"],
      ["2026-10-01", "2026-12-31"],
      ["2027-01-01", "2027-03-31"],
      ["2027-04-01", "2027-06-30"],
    ]);
    const m = fyWindows(FY, "Monthly");
    expect(m).toHaveLength(12);
    expect(m[7]).toMatchObject({ label: "Feb", start: "2027-02-01", end: "2027-02-28" });
  });
});

describe("buildFyBillTracker", () => {
  it("places council instalments in their quarters: paid, due, future", () => {
    const [row] = run([line({})], {
      bills: [
        bill({ dueDate: "2026-08-31", status: "Paid", paidDate: "2026-08-28" }),
        bill({ dueDate: "2026-11-30", status: "Paid", paidDate: "2026-11-30" }),
        bill({ dueDate: "2027-02-28" }),
        bill({ dueDate: "2027-05-31" }),
      ],
    });
    expect(row.slots.map((s) => s.state)).toEqual(["paid", "paid", "due", "due"]);
    expect(row.slots[0]).toMatchObject({ amount: 600, date: "2026-08-28" });
    expect(row.paidTotal).toBe(1200);
    expect(row.owedTotal).toBe(1200);
  });

  it("flags an ended quarter with nothing on file as missing, the current one as not yet", () => {
    const [row] = run([line({ type: "Water" })]);
    expect(row.slots.map((s) => s.state)).toEqual(["missing", "upcoming", "upcoming", "upcoming"]);
    expect(missingBillCount([row])).toBe(1);
  });

  it("marks a past-due unpaid bill overdue", () => {
    const [row] = run([line({})], { bills: [bill({ dueDate: "2026-11-30" })] });
    expect(row.slots[1]).toMatchObject({ state: "overdue", amount: 600, date: "2026-11-30" });
  });

  it("counts land tax paid as an expense with no bill", () => {
    const [row] = run([line({ type: "Land Tax", frequency: "Annual" })], {
      expenses: [expense({ cost: 1850, date: "2026-11-30" })],
    });
    expect(row.slots).toHaveLength(1);
    expect(row.slots[0]).toMatchObject({ state: "paid", amount: 1850, date: "2026-11-30" });
  });

  it("does not count a paid bill and its linked expense twice", () => {
    const e = expense({ id: "e1", category: "Council Rates", cost: 600, date: "2026-08-28" });
    const [row] = run([line({})], {
      bills: [bill({ status: "Paid", paidDate: "2026-08-28", linkedExpenseId: "e1" })],
      expenses: [e],
    });
    expect(row.slots[0].amount).toBe(600);
  });

  it("shows not-taken insurance as reviewed, never missing", () => {
    const [row] = run([line({ type: "Insurance", status: "not_taken", frequency: "Annual" })]);
    expect(row.slots).toEqual([expect.objectContaining({ state: "na" })]);
    expect(row.missingCount).toBe(0);
  });

  it("treats one whole-year payment as covering the later quarters", () => {
    const [row] = run([line({ expectedAmount: 2400 })], {
      bills: [bill({ amount: 2350, dueDate: "2026-08-31", status: "Paid", paidDate: "2026-08-20" })],
    });
    expect(row.slots.map((s) => s.state)).toEqual(["paid", "paid", "paid", "paid"]);
    expect(row.slots[2].coveredByAnnual).toBe(true);
    expect(row.paidTotal).toBe(2350);
  });

  it("tracks rent per month: full, part, none, upcoming", () => {
    const tenants = [{ id: "t1", propertyId: "p1", rentAmount: 600, rentFrequency: "Weekly", leaseStart: "2026-01-01" } as Tenant];
    const monthly = (600 * 52) / 12; // 2600
    const credit = (date: string, credit: number) =>
      ({ id: date, tenantId: "t1", date, type: "Rent Payment", description: "", debit: 0, credit }) as LedgerEntry;
    const [row] = run([line({ type: "Rent", frequency: "Monthly" })], {
      tenants,
      ledger: [credit("2026-07-15", monthly), credit("2026-08-15", 1300), credit("2026-10-20", monthly)],
    });
    expect(row.slots.slice(0, 7).map((s) => s.state)).toEqual(["paid", "part", "missing", "paid", "missing", "upcoming", "upcoming"]);
    expect(row.slots[0].expected).toBeCloseTo(monthly, 2);
    expect(missingBillCount([row])).toBe(0); // rent gaps aren't counted as missing bills
  });

  it("stops expecting rent after the tenant moved out", () => {
    const tenants = [{ id: "t1", propertyId: "p1", rentAmount: 600, rentFrequency: "Weekly", vacatingDate: "2026-08-31" } as Tenant];
    const [row] = run([line({ type: "Rent", frequency: "Monthly" })], { tenants });
    expect(row.slots.slice(0, 3).map((s) => s.state)).toEqual(["missing", "missing", "na"]);
  });
});

describe("defaultBillSchedule", () => {
  it("suggests council/land tax/water/insurance, strata when levied, and rent when tenanted", () => {
    const lines = defaultBillSchedule(
      { strataLevyFrequency: "Quarterly" },
      [{ premiumFrequency: "Monthly", premium: 120 }],
      [{ id: "t1" }],
      TODAY,
    );
    expect(lines.map((l) => [l.type, l.frequency, l.status])).toEqual([
      ["Council Rates", "Quarterly", "expected"],
      ["Land Tax", "Annual", "expected"],
      ["Water", "Quarterly", "expected"],
      ["Insurance", "Monthly", "expected"],
      ["Strata", "Quarterly", "expected"],
      ["Rent", "Monthly", "expected"],
    ]);
    expect(lines[3].expectedAmount).toBe(1440);
  });
});
