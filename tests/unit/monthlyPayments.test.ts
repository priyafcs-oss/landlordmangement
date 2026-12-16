import { describe, expect, it } from "vitest";
import { buildMonthlyPayments, shiftMonth } from "@/lib/monthlyPayments";
import type { Expense, LedgerEntry, Loan, LoanStatement, Property, PropertyBill, Tenant } from "@/lib/types";

const TODAY = "2026-12-16";
const facer = { id: "p1", address: "10 Facer Ct" } as Property;
const cornelia = { id: "p2", address: "159 Cornelia Rd" } as Property;
let n = 0;
const bill = (over: Partial<PropertyBill>) =>
  ({ id: `b${n++}`, propertyId: "p1", billType: "Council Rates", amount: 612, dueDate: "2026-12-20", status: "Unpaid", ...over }) as PropertyBill;
const loan = (over: Partial<Loan>) =>
  ({ id: `l${n++}`, propertyId: "p1", bankName: "ANZ", totalBalance: 1, interestRate: 6, monthlyEmi: 5000, repaymentFrequency: "Monthly", dueDayOfMonth: 8, isDirectDebit: false, ...over }) as Loan;

const run = (data: { properties?: Property[]; bills?: PropertyBill[]; expenses?: Expense[]; ledger?: LedgerEntry[]; tenants?: Tenant[]; loans?: Loan[]; loanStatements?: LoanStatement[] }, month = "2026-12") =>
  buildMonthlyPayments({
    properties: data.properties ?? [facer],
    bills: data.bills ?? [],
    expenses: data.expenses ?? [],
    ledger: data.ledger ?? [],
    tenants: data.tenants ?? [],
    loans: data.loans ?? [],
    loanStatements: data.loanStatements ?? [],
    insurancePolicies: [],
    month,
    today: TODAY,
  });

describe("buildMonthlyPayments", () => {
  it("shows the bill due in the month, or the next one when nothing falls in it", () => {
    const due = bill({ dueDate: "2026-12-20" });
    const next = bill({ billType: "Water", dueDate: "2027-01-20", amount: 310 });
    const [row] = run({ bills: [due, next] }).rows;
    expect(row.bills["Council Rates"]?.thisMonth).toEqual([expect.objectContaining({ state: "due", date: "2026-12-20", amount: 612 })]);
    expect(row.bills.Water?.thisMonth).toEqual([]);
    expect(row.bills.Water?.next).toMatchObject({ date: "2027-01-20", amount: 310 });
  });

  it("flags a quarter that ended earlier this FY with no bill", () => {
    const [row] = run({ bills: [bill({ billType: "Water", dueDate: "2026-11-20", status: "Paid", paidDate: "2026-11-18" })] }).rows;
    // Q1 (Jul–Sep) water has nothing on file.
    expect(row.bills.Water?.missedEarlier).toEqual([expect.objectContaining({ state: "missing", date: "2026-09-30" })]);
    expect(row.attention).toBeGreaterThan(0);
  });

  it("finds a land tax instalment due this month even when the plan started last FY", () => {
    const plan = ["2026-04-20", "2026-11-18", "2026-12-18"].map((d, i) =>
      bill({ billType: "Land Tax", dueDate: d, amount: 678, billGroupId: "g", label: `Instalment ${i + 1}`, status: "Paid", paidDate: "2026-11-18" }),
    );
    const [row] = run({ bills: plan }).rows;
    expect(row.bills["Land Tax"]?.thisMonth).toEqual([expect.objectContaining({ state: "paid", date: "2026-12-18", paidDate: "2026-11-18" })]);
  });

  it("groups manual loan transfers by paying account and leaves direct debits out", () => {
    const res = run(
      {
        properties: [facer, cornelia],
        loans: [
          loan({ propertyId: "p1", linkedBankAccount: "Offset 1234", monthlyEmi: 7341 }),
          loan({ propertyId: "p2", linkedBankAccount: "Offset 1234", monthlyEmi: 5230, dueDayOfMonth: 20 }),
          loan({ propertyId: "p2", isDirectDebit: true, linkedBankAccount: "Redraw", dueDayOfMonth: 14 }),
        ],
      },
      "2027-01",
    );
    expect(res.transfers).toHaveLength(1);
    expect(res.transfers[0]).toMatchObject({ account: "Offset 1234", total: 12571 });
    expect(res.transfers[0].items.map((i) => i.date)).toEqual(["2027-01-08", "2027-01-20"]);
    expect(res.rows[1].loans).toHaveLength(2);
  });

  it("shows rent part-paid for the month", () => {
    const tenants = [{ id: "t1", propertyId: "p1", rentAmount: 600, rentFrequency: "Weekly" } as Tenant];
    const ledger = [{ id: "r", tenantId: "t1", date: "2026-12-05", type: "Rent Payment", description: "", debit: 0, credit: 1300 } as LedgerEntry];
    const [row] = run({ tenants, ledger }).rows;
    expect(row.rent[0].slot).toMatchObject({ state: "part", amount: 1300 });
  });

  it("leaves sold properties out", () => {
    expect(run({ properties: [facer, { ...cornelia, saleDate: "2025-01-01" }] }).rows.map((r) => r.property.id)).toEqual(["p1"]);
  });
});

describe("other bills column", () => {
  it("lists bills outside the tracked columns due this month, plus older unpaid ones", () => {
    const [row] = run({
      bills: [
        bill({ id: "elec", billType: "Electricity", amount: 220, dueDate: "2026-12-28", providerName: "AGL" }),
        bill({ id: "old", billType: "Other", amount: 480, dueDate: "2026-10-05", label: "Plumber" }),
        bill({ id: "oldpaid", billType: "Other", amount: 90, dueDate: "2026-10-05", status: "Paid", paidDate: "2026-10-04" }),
        bill({ id: "jan", billType: "Gas", amount: 75, dueDate: "2027-01-10" }),
        bill({ id: "council", billType: "Council Rates", dueDate: "2026-12-20" }),
      ],
    }).rows;
    expect(row.otherBills.map((e) => [e.bill?.id, e.state, e.label])).toEqual([
      ["old", "overdue", "Other · Plumber"],
      ["elec", "due", "Electricity · AGL"],
    ]);
  });
});

describe("shiftMonth", () => {
  it("moves across year ends", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  });
});
