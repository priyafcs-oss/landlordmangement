import { describe, expect, it } from "vitest";
import { vacateSettlement } from "@/lib/calculations";
import type { LedgerEntry, RentChange, Tenant, TenantInvoice } from "@/lib/types";

// $700/week = $100/day, lease from Sat 3 Oct 2026.
const tenant = {
  id: "t1",
  leaseStart: "2026-10-03",
  paidUpToDate: "2026-10-02",
  rentAmount: 700,
  rentFrequency: "Weekly",
} as unknown as Tenant;

const pay = (date: string, credit: number) =>
  ({
    id: crypto.randomUUID(),
    tenantId: "t1",
    date,
    type: "Rent Payment",
    description: "",
    debit: 0,
    credit,
  }) as LedgerEntry;

describe("vacateSettlement", () => {
  it("returns null without a vacating date", () => {
    expect(vacateSettlement(tenant, [])).toBeNull();
  });

  it("charges rent pro-rata through the vacating date inclusive", () => {
    // 3 Oct → 12 Oct inclusive = 10 days = $1,000; paid one week ($700) → owes $300.
    const s = vacateSettlement(tenant, [pay("2026-10-03", 700)], [], [], "2026-10-12");
    expect(s).toMatchObject({
      rentToVacate: 1000,
      netPaid: 700,
      balance: 300,
      paidUpTo: "2026-10-09",
      daysUnpaid: 3,
    });
  });

  it("reports a refund when paid past the vacating date", () => {
    const s = vacateSettlement(tenant, [pay("2026-10-03", 1400)], [], [], "2026-10-12");
    expect(s?.balance).toBe(-400);
  });

  it("adds unpaid invoices to what's owed", () => {
    const inv = [{ id: "i1", tenantId: "t1", amountDue: 150 } as TenantInvoice];
    const s = vacateSettlement(tenant, [pay("2026-10-03", 1000)], inv, [], "2026-10-12");
    expect(s?.balance).toBe(150);
  });

  it("uses the rent in effect on each day", () => {
    // Rent rises to $1,400/week ($200/day) from 10 Oct: 7×$100 + 3×$200 = $1,300.
    const rc = [
      {
        id: "rc1",
        tenantId: "t1",
        changeDate: "2026-10-10",
        oldRent: 700,
        newRent: 1400,
      } as RentChange,
    ];
    const s = vacateSettlement({ ...tenant, rentAmount: 1400 }, [], [], rc, "2026-10-12");
    expect(s?.rentToVacate).toBe(1300);
  });

  it("reads tenant.vacatingDate by default", () => {
    expect(vacateSettlement({ ...tenant, vacatingDate: "2026-10-05" }, [])?.rentToVacate).toBe(300);
  });
});
