import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildActivityFeed } from "@/lib/calculations";
import type { Expense, LedgerEntry, Property, Tenant } from "@/lib/types";

const properties = [{ id: "p1", address: "12 Facer Ct" } as Property];
const tenants = [{ id: "t1", name: "Cary", propertyId: "p1" } as Tenant];
const expense = (over: Partial<Expense>) =>
  ({ id: "e1", itemName: "Land tax", cost: 1850, date: "2026-11-30", propertyId: "p1", source: "manual", ...over }) as Expense;
const rent = (over: Partial<LedgerEntry>) =>
  ({ id: "l1", tenantId: "t1", date: "2026-12-01", type: "Rent Payment", description: "", debit: 0, credit: 700, ...over }) as LedgerEntry;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 16, 12)); // 16 Dec 2026
});
afterEach(() => vi.useRealTimers());

describe("buildActivityFeed", () => {
  it("shows manually recorded payments like land tax, and rent from any source", () => {
    const items = buildActivityFeed({
      expenses: [expense({})],
      ledger: [rent({ source: "manual" }), rent({ id: "l2", date: "2026-12-08", source: "agent_statement" })],
      properties,
      tenants,
    });
    expect(items.map((i) => [i.label, i.amount])).toEqual([
      ["Rent received · Cary · 12 Facer Ct", 700],
      ["Rent received · Cary · 12 Facer Ct", 700],
      ["Paid Land tax · 12 Facer Ct", -1850],
    ]);
  });

  it("leaves out paperwork, tenant charges and future-dated rows", () => {
    const items = buildActivityFeed({
      expenses: [expense({ date: "2027-01-15" })],
      ledger: [rent({ credit: 0, debit: 85, type: "Water Invoice" })],
      properties,
      tenants,
    });
    expect(items).toEqual([]);
  });

  it("labels income on non-property assets as received", () => {
    const items = buildActivityFeed({
      expenses: [expense({ itemName: "ETF dividend", direction: "Income", propertyId: undefined, cost: 120 })],
      ledger: [],
      properties,
      tenants,
    });
    expect(items[0]).toMatchObject({ label: "Received ETF dividend", amount: 120 });
  });
});
