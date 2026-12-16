import { describe, expect, it } from "vitest";
import {
  invoiceStatusMap,
  matchRechargeInvoices,
  slotDocuments,
  slotRecharge,
} from "@/lib/trackerRecharge";
import type { Expense, LedgerEntry, PropertyBill, Tenant, TenantInvoice } from "@/lib/types";

const tenant = {
  id: "t1",
  name: "Sam",
  rentAmount: 0,
  rentFrequency: "Weekly",
  leaseStart: "2026-07-01",
} as Tenant;

const waterBill = (over: Partial<PropertyBill> = {}): PropertyBill =>
  ({
    id: "w1",
    propertyId: "p1",
    billType: "Water",
    amount: 300,
    dueDate: "2026-08-20",
    issueDate: "2026-08-01",
    status: "Paid",
    lineItems: [
      { description: "Service charge", amount: 180 },
      {
        description: "Water usage",
        amount: 120,
        rechargeToTenant: true,
        tenantId: "t1",
        recharged: true,
      },
    ],
    ...over,
  }) as PropertyBill;

const usageInvoice: TenantInvoice = {
  id: "inv1",
  tenantId: "t1",
  chargeType: "Water Usage",
  amountDue: 120,
  dateIssued: "2026-08-01",
  dueDate: "2026-08-15",
  description: "Water usage",
};

describe("water recharge tracking", () => {
  it("links a recharged usage line to its invoice and reads whether the tenant paid", () => {
    const bill = waterBill();
    const matched = matchRechargeInvoices([bill], [], [usageInvoice]);
    expect(matched.get("bill:w1:1")?.id).toBe("inv1");

    const unpaid = slotRecharge(
      [bill],
      [],
      matched,
      invoiceStatusMap([tenant], [], [usageInvoice]),
      {
        isWater: true,
        hasTenant: true,
      },
    );
    expect(unpaid).toMatchObject({ state: "unpaid", amount: 120 });

    const payment = {
      id: "l1",
      tenantId: "t1",
      date: "2026-08-10",
      type: "Payment",
      description: "Water",
      debit: 0,
      credit: 120,
    } as unknown as LedgerEntry;
    const paid = slotRecharge(
      [bill],
      [],
      matched,
      invoiceStatusMap([tenant], [payment], [usageInvoice]),
      {
        isWater: true,
        hasTenant: true,
      },
    );
    expect(paid?.state).toBe("paid");
  });

  it("flags a water bill not yet invoiced, and one the landlord chose not to recharge", () => {
    const plain = waterBill({ lineItems: [{ description: "Water usage", amount: 120 }] });
    const opts = { isWater: true, hasTenant: true };
    expect(slotRecharge([plain], [], new Map(), new Map(), opts)?.state).toBe("not_invoiced");
    expect(
      slotRecharge([{ ...plain, tenantRebillStatus: "resolved" }], [], new Map(), new Map(), opts)
        ?.state,
    ).toBe("no_recharge");
    // Council rates that weren't recharged say nothing.
    expect(
      slotRecharge([plain], [], new Map(), new Map(), { isWater: false, hasTenant: true }),
    ).toBeUndefined();
    // No tenant → nothing to invoice.
    expect(
      slotRecharge([plain], [], new Map(), new Map(), { isWater: true, hasTenant: false }),
    ).toBeUndefined();
  });

  it("never lets two identical charges claim the same invoice", () => {
    const a = waterBill({ id: "a" });
    const b = waterBill({ id: "b", issueDate: "2026-11-01" });
    const matched = matchRechargeInvoices([a, b], [], [usageInvoice]);
    expect(matched.get("bill:a:1")?.id).toBe("inv1");
    expect(matched.has("bill:b:1")).toBe(false);
    expect(
      slotRecharge([b], [], matched, new Map(), { isWater: true, hasTenant: true })?.state,
    ).toBe("invoiced");
  });
});

describe("slotDocuments", () => {
  it("collects the bill, receipts and agent statements once each", () => {
    const docs = slotDocuments({
      bills: [waterBill({ sourceFileName: "water.pdf", sourceFileData: "storage:a" })],
      expenses: [
        {
          id: "e1",
          source: "agent_statement",
          sourceFileName: "stmt.pdf",
          sourceFileData: "storage:s",
        } as Expense,
      ],
      ledger: [
        {
          id: "l1",
          source: "agent_statement",
          sourceFileName: "stmt.pdf",
          sourceFileData: "storage:s",
        } as LedgerEntry,
      ],
    });
    expect(docs.map((d) => d.label)).toEqual(["Water bill", "Agent statement"]);
  });
});
