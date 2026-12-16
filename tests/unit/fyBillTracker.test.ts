import { describe, expect, it } from "vitest";
import {
  buildFyBillTracker,
  buildLoanTrackerRows,
  defaultBillSchedule,
  fyWindows,
  missingBillCount,
  tenancyPeriods,
  rentCoverage,
} from "@/lib/fyBillTracker";
import type { BillScheduleLine, Expense, LedgerEntry, Loan, LoanStatement, PropertyBill, Tenant } from "@/lib/types";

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

describe("yearly bill paid by an instalment plan across 30 June", () => {
  it("keeps all 9 land tax instalments together, including the 3 due last FY", () => {
    const dues = ["2026-04-20", "2026-04-20", "2026-06-19", "2026-07-20", "2026-08-19", "2026-09-18", "2026-10-19", "2026-11-18", "2026-12-18"];
    const plan = dues.map((d, i) =>
      bill({ id: `lt${i + 1}`, billType: "Land Tax", amount: 678, dueDate: d, label: `Instalment ${i + 1}`, billGroupId: "bg1", status: i < 8 ? "Paid" : "Unpaid", paidDate: i < 8 ? d : undefined }),
    );
    const [row] = run([line({ type: "Land Tax", frequency: "Annual" })], { bills: plan });
    expect(row.slots[0].bills.map((b) => b.id)).toEqual(plan.map((b) => b.id));
    expect(row.paidTotal).toBe(8 * 678);
    expect(row.owedTotal).toBe(678);
    expect(row.slots[0]).toMatchObject({ state: "due", date: "2026-12-18" });
  });
});

describe("buildLoanTrackerRows", () => {
  const loan = (over: Partial<Loan>) =>
    ({ id: "ln1", propertyId: "p1", bankName: "ANZ", totalBalance: 1, interestRate: 6, monthlyEmi: 5000, repaymentFrequency: "Monthly", dueDayOfMonth: 8, nextRepaymentDate: "2027-01-08", isDirectDebit: false, ...over }) as Loan;
  const stmt = (periodEnd: string, repaymentsMade?: number) => ({ id: periodEnd + repaymentsMade, loanId: "ln1", periodEnd, repaymentsMade }) as LoanStatement;

  it("shows recorded repayments, unrecorded past ones, and the next one due", () => {
    const [row] = buildLoanTrackerRows({
      loans: [loan({})],
      statements: [stmt("2026-07-08", 4960), stmt("2026-07-08", 4960), stmt("2026-07-08"), stmt("2026-08-10", 4960)],
      fy: FY,
      today: TODAY,
    });
    expect(row.slots.slice(0, 7).map((s) => s.state)).toEqual(["paid", "paid", "unconfirmed", "unconfirmed", "unconfirmed", "unconfirmed", "due"]);
    expect(row.slots[0].amount).toBe(4960); // duplicate statement line counted once
    expect(row.slots[6]).toMatchObject({ date: "2027-01-08", amount: 5000 });
    expect(row.slots[7].state).toBe("upcoming");
    expect(row.next).toEqual({ date: "2027-01-08", amount: 5000 });
    expect(row.paidTotal).toBe(9920);
  });

  it("marks past repayments with no statement as unconfirmed, direct debit or not", () => {
    const [row] = buildLoanTrackerRows({ loans: [loan({ isDirectDebit: true, dueDayOfMonth: 14, nextRepaymentDate: "2026-12-14" })], statements: [], fy: FY, today: TODAY });
    expect(row.slots.slice(0, 6).map((s) => s.state)).toEqual(["unconfirmed", "unconfirmed", "unconfirmed", "unconfirmed", "unconfirmed", "unconfirmed"]);
    expect(row.next?.date).toBe("2027-01-14");
  });

  it("skips paid-off loans and loans with no repayment amount", () => {
    expect(buildLoanTrackerRows({ loans: [loan({ status: "Paid Off" }), loan({ monthlyEmi: 0 })], statements: [], fy: FY, today: TODAY })).toEqual([]);
  });
});

describe("rent with old tenant records that carry no dates (Facer Ct)", () => {
  const t = (id: string, leaseStart?: string) =>
    ({ id, propertyId: "p1", rentAmount: 1170, rentFrequency: "Weekly", leaseStart }) as Tenant;
  const credit = (tenantId: string, date: string, amount: number) =>
    ({ id: tenantId + date, tenantId, date, type: "Rent Payment", description: "", debit: 0, credit: amount }) as LedgerEntry;
  const tenants = [t("cary", "2026-03-14"), t("owen"), t("newin")];
  const ledger = [
    credit("newin", "2026-02-02", 1000),
    credit("owen", "2026-02-26", 1755),
    credit("cary", "2026-07-06", 2340),
    credit("cary", "2026-07-17", 2340),
  ];

  it("expects only the current tenant's rent, not every tenant ever recorded", () => {
    const periods = tenancyPeriods(tenants, ledger);
    expect(periods.map((p) => [p.tenant.id, p.start, p.end])).toEqual([
      ["newin", "2026-02-02", "2026-02-25"],
      ["owen", "2026-02-26", "2026-03-13"],
      ["cary", "2026-03-14", "9999-12-31"],
    ]);
    const [row] = run([line({ type: "Rent", frequency: "Monthly" })], { tenants, ledger });
    expect(row.slots[0].expected).toBeCloseTo((1170 * 52) / 12, 2); // $5,070, not $15,210
  });

  it("counts two fortnightly payments in a 31-day month as received, not part", () => {
    const [row] = run([line({ type: "Rent", frequency: "Monthly" })], { tenants, ledger });
    expect(row.slots[0]).toMatchObject({ state: "paid", amount: 4680 });
  });
});

describe("rent per dwelling (Cornelia Rd, Junee St)", () => {
  const credit = (tenantId: string, date: string, amount: number) =>
    ({ id: tenantId + date, tenantId, date, type: "Rent Payment", description: "", debit: 0, credit: amount }) as LedgerEntry;
  const units = [
    { id: "u1", label: "Unit 1" },
    { id: "u2", label: "Unit 2" },
    { id: "u3", label: "Unit 3" },
  ];
  const tenants = [
    { id: "sarb", name: "Sarbjeet", propertyId: "p1", rentAmount: 1000, rentFrequency: "Weekly", leaseStart: "2025-03-29", unitId: "u1" },
    { id: "vinay", name: "Vinay", propertyId: "p1", rentAmount: 600, rentFrequency: "Weekly", leaseStart: "2025-11-07", vacatingDate: "2026-11-22", unitId: "u2" },
    { id: "robin", name: "Robin", propertyId: "p1", rentAmount: 550, rentFrequency: "Weekly", leaseStart: "2026-11-22", unitId: "u2" },
    { id: "yadu", name: "Yadu", propertyId: "p1", rentAmount: 400, rentFrequency: "Weekly", leaseStart: "2026-07-26" },
  ] as Tenant[];
  const ledger = [credit("sarb", "2026-11-15", 4000), credit("yadu", "2026-11-28", 1600)];
  const rentLine = line({ type: "Rent", frequency: "Monthly" });

  it("tracks rent by default even though the property is the owner's home", () => {
    expect(defaultBillSchedule({}, [], tenants, TODAY).find((l) => l.type === "Rent")?.status).toBe("expected");
  });

  it("gives each dwelling its own rent row, plus a row for a tenant with no dwelling set", () => {
    const rows = buildFyBillTracker({ schedule: [rentLine], fy: FY, bills: [], expenses: [], ledger, tenants, units, today: TODAY });
    expect(rows.map((r) => r.label)).toEqual([
      "Rent income · Unit 1",
      "Rent income · Unit 2",
      "Rent income · Unit 3",
      "Rent income · Yadu (no dwelling set)",
    ]);
    const monthly = (w: number) => (w * 52) / 12;
    // Unit 2 in November: Vinay to the 21st, Robin from the 22nd — one tenant at a time.
    expect(rows[1].slots[4].expected).toBeCloseTo(monthly(600) * (21 / 30) + monthly(550) * (9 / 30), 0);
    expect(rows[2].slots[4].state).toBe("na"); // vacant / nobody assigned
    expect(rows[3].dwelling).toMatchObject({ unassigned: true });
  });

  it("hands a dwelling over to the next tenant even when the old record has no end date", () => {
    const flat = [
      { id: "peter", name: "Peter", propertyId: "p1", rentAmount: 380, rentFrequency: "Weekly", leaseStart: "2024-01-19", unitId: "gf" },
      { id: "jas", name: "Jaspreet", propertyId: "p1", rentAmount: 530, rentFrequency: "Weekly", leaseStart: "2026-07-01", unitId: "gf" },
    ] as Tenant[];
    const periods = tenancyPeriods(flat, [], [{ id: "gf" }]);
    expect(periods.find((p) => p.tenant.id === "peter")?.end).toBe("2026-06-30");
  });
});

describe("rent paid in advance counts in the months it covers (Junee St)", () => {
  const credit = (date: string, amount: number, description: string) =>
    ({ id: date, tenantId: "em", date, type: "Rent Payment", description, debit: 0, credit: amount }) as LedgerEntry;
  const tenants = [{ id: "em", propertyId: "p1", rentAmount: 700, rentFrequency: "Weekly", leaseStart: "2026-07-01" } as Tenant];
  const ledger = [
    credit("2026-08-06", 700, "Rent - Paid from 02/08/2026 to 08/08/2026"),
    credit("2026-08-12", 2000, "Rent - Paid from 09/08/2026 to 22/08/2026"),
    credit("2026-08-17", 5000, "Rent - Paid from 23/08/2026 to 17/10/2026 (Effective 17/10/2026)"),
  ];

  it("reads the covered dates off an agent statement line", () => {
    expect(rentCoverage(ledger[2])).toEqual({ start: "2026-08-23", end: "2026-10-17" });
    expect(rentCoverage({ description: "Bank transfer" })).toBeUndefined();
  });

  it("spreads the $5,000 advance over Aug–Oct instead of piling it into August", () => {
    const [row] = run([line({ type: "Rent", frequency: "Monthly" })], { tenants, ledger });
    const [jul, aug, sep, oct, nov] = row.slots;
    const perDay = 5000 / 56; // 23 Aug – 17 Oct
    expect(jul.state).toBe("missing");
    expect(aug.amount).toBeCloseTo(700 + 2000 + perDay * 9, 0);
    expect(sep).toMatchObject({ state: "paid" });
    expect(sep.amount).toBeCloseTo(perDay * 30, 0);
    expect(oct.amount).toBeCloseTo(perDay * 17, 0);
    expect(oct.state).toBe("part"); // paid only to 17 Oct
    expect(nov.state).toBe("missing");
  });
});

describe("manual rent payments laid back from the paid-up date (Cornelia Unit 2)", () => {
  const pay = (tenantId: string, date: string, amount: number, description = "Payment received") =>
    ({ id: tenantId + date + amount, tenantId, date, type: "Rent Payment", description, debit: 0, credit: amount }) as LedgerEntry;
  const units = [{ id: "u2", label: "Unit 2" }];
  const vinay = { id: "vinay", name: "Vinay", propertyId: "p1", rentAmount: 600, rentFrequency: "Weekly", leaseStart: "2025-11-07", vacatingDate: "2026-11-22", paidUpToDate: "2026-11-22", unitId: "u2" } as Tenant;
  const robin = { id: "robin", name: "Robin", propertyId: "p1", rentAmount: 550, rentFrequency: "Weekly", leaseStart: "2026-11-22", paidUpToDate: "2026-12-19", unitId: "u2" } as Tenant;
  const ledger = [
    pay("vinay", "2026-10-11", 1200, "Payment received (14 days)"),
    pay("vinay", "2026-10-19", 1710, "Payment received (19 days)"),
    pay("vinay", "2026-10-29", 441.59, "Payment received (5 days)"),
    pay("vinay", "2026-11-12", 972, "Facer landtax payment"),
    pay("vinay", "2026-11-29", 464.45, "Pending rent deduction form Bond"),
    pay("vinay", "2026-11-29", 100, "bond deduction for backyard mowing expense"),
    // Robin: $2,200 bond paid in as a payment, then rent.
    pay("robin", "2026-11-14", 2200),
    pay("robin", "2026-11-22", 1100),
    pay("robin", "2026-12-07", 1100),
  ];

  it("counts October's prepaid days in November, so Vinay's paid-up November shows received", () => {
    const [row] = buildFyBillTracker({
      schedule: [line({ type: "Rent", frequency: "Monthly" })],
      fy: FY,
      bills: [],
      expenses: [],
      ledger,
      tenants: [vinay, robin],
      units,
      today: TODAY,
    });
    const nov = row.slots[4];
    expect(nov.state).toBe("paid");
    // Vinay 1–22 Nov at $600/wk + Robin 22–30 Nov at $550/wk, nothing from Robin's bond before the 22nd.
    const perDay = (w: number) => (w * 52) / 365;
    expect(nov.amount).toBeCloseTo(perDay(600) * 22 + perDay(550) * 9, -1);
  });
});
