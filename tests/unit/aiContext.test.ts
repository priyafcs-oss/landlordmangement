import { describe, expect, it, vi } from "vitest";
import { buildAiPortfolioData } from "@/lib/aiContext";
import { askAi, canAskAi, onAskAi } from "@/lib/askAi";
import type { AppState } from "@/lib/types";

const state = {
  properties: [{ id: "p1", address: "1 Junee St", photos: ["data:image/png;base64,AAAA"] }],
  tenants: [{ id: "t1", name: "Peter", propertyId: "p1", rentAmount: 450, rentFrequency: "Weekly", leaseStart: "2025-11-29" }],
  ledger: [
    { id: "l1", tenantId: "t1", date: "2025-11-28", type: "Rent Payment", description: "Refund Rent", debit: 0, credit: -1350, sourceFileName: "stmt.pdf", sourceFileData: "storage:abc" },
  ],
  invoices: [],
  rentChanges: [],
  bills: [{ id: "b1", propertyId: "p1", billType: "Water", amount: 443.24, dueDate: "2025-11-24", status: "Paid", sourceFileData: "gdrive:xyz", sourceFileName: "water.pdf" }],
  expenses: [],
  aiProposals: [{ id: "a1", kind: "rent_ledger", status: "pending", payload: { netToOwner: 1304.87 }, sourceFileData: "storage:s" }],
  aiConfig: { enabled: true, secretThing: "x" },
} as unknown as AppState;

describe("AI assistant data", () => {
  it("sends every table without document contents, plus live balances", () => {
    const data = buildAiPortfolioData(state);
    const json = JSON.stringify(data);
    expect(json).not.toContain("storage:");
    expect(json).not.toContain("gdrive:");
    expect(json).not.toContain("base64");
    expect(json).not.toContain("secretThing");
    // File names stay, so the assistant can say which document a line came from.
    expect(json).toContain("water.pdf");
    expect(json).toContain("stmt.pdf");
    const tables = data.tables as Record<string, unknown[]>;
    expect(tables.ledger).toHaveLength(1);
    expect(tables.aiProposals).toHaveLength(1);
    expect((data.propertyNames as Record<string, string>).p1).toBeTruthy();
    expect((data.tenantBalances as { name: string }[])[0].name).toBe("Peter");
  });
});

describe("askAi", () => {
  it("reaches the mounted panel, and reports when nothing is listening", () => {
    expect(canAskAi()).toBe(false);
    const listener = vi.fn();
    const off = onAskAi(listener);
    expect(canAskAi()).toBe(true);
    askAi({ question: "Why?", about: { x: 1 } });
    expect(listener).toHaveBeenCalledWith({ question: "Why?", about: { x: 1 } });
    off();
    expect(canAskAi()).toBe(false);
  });
});
