import { describe, expect, it, vi } from "vitest";
import { applyEdit, resolveEdit, undoEdit, type EditActions, type RawEdit } from "@/lib/aiEdits";
import type { AiEditLogEntry, AppState } from "@/lib/types";

function makeState(): AppState {
  return {
    properties: [{ id: "p1", address: "1 Junee St" }],
    tenants: [{ id: "t1", name: "Sam", propertyId: "p1" }, { id: "t9", name: "Other", propertyId: "p2" }],
    bills: [
      {
        id: "b1", propertyId: "p1", billType: "Water", amount: 300, dueDate: "2025-11-24", issueDate: "2025-11-01", status: "Paid", source: "Email",
        lineItems: [
          { description: "Service charge", amount: 180, category: "Water" },
          { description: "Water usage", amount: 120, category: "Water" },
        ],
        tenantRebillStatus: "pending",
      },
      { id: "b2", propertyId: "p1", billType: "Council Rates", amount: 600, dueDate: "2026-02-28", status: "Unpaid" },
    ],
    expenses: [{ id: "x1", itemName: "Fee", cost: 30, date: "2025-11-30", category: "Property Agent Fees", source: "agent_statement" }],
    reminders: [{ id: "r1", title: "Chase water", completed: false, dismissed: false, source: "manual" }],
    aiProposals: [
      {
        id: "a1", kind: "rent_ledger", status: "pending", sourceFileName: "junee.pdf",
        payload: { transactions: [{ date: "2025-11-28", amount: 1350, description: "Refund Rent", tenantName: "PETER" }], expenseLines: [] },
      },
      { id: "a2", kind: "rent_ledger", status: "applied", payload: { transactions: [{ date: "2025-10-01", amount: 5, description: "x" }] } },
    ],
    ledger: [],
    invoices: [],
  } as unknown as AppState;
}

/** Store stand-in that applies patches to the state in place, like the real store would. */
function actionsFor(state: AppState) {
  const log: AiEditLogEntry[] = [];
  const patch = (table: string) => (id: string, p: Record<string, unknown>) => {
    const rows = (state as unknown as Record<string, Record<string, unknown>[]>)[table];
    const i = rows.findIndex((r) => r.id === id);
    rows[i] = { ...rows[i], ...p };
  };
  const a: EditActions = {
    updateBill: patch("bills") as EditActions["updateBill"],
    updateExpense: patch("expenses") as EditActions["updateExpense"],
    updateReminder: patch("reminders") as EditActions["updateReminder"],
    updateTenant: patch("tenants") as EditActions["updateTenant"],
    updateProposal: patch("aiProposals") as EditActions["updateProposal"],
    addInvoice: vi.fn((inv) => {
      state.invoices.push({ ...inv, id: "inv1" });
      return "inv1";
    }),
    deleteInvoice: vi.fn((id) => {
      state.invoices = state.invoices.filter((i) => i.id !== id);
    }),
    addAiEditLog: (e) => log.push({ ...e, id: `log${log.length}` }),
    updateAiEditLog: (id, p) => Object.assign(log.find((l) => l.id === id)!, p),
  };
  return { a, log };
}

const edit = (over: Partial<RawEdit>): RawEdit => ({ editId: "e1", kind: "update_field", table: "bills", recordId: "b1", summary: "s", ...over });

describe("AI edit safety rules", () => {
  it("rejects anything outside the allow-list", () => {
    const s = makeState();
    expect(resolveEdit(s, edit({ table: "ledger", recordId: "l1", field: "credit", newValue: "1" })).ok).toBe(false);
    expect(resolveEdit(s, edit({ field: "status", newValue: "Paid" })).ok).toBe(false); // can't mark paid
    expect(resolveEdit(s, edit({ field: "amount", newValue: "999" })).ok).toBe(false); // paid bill
    expect(resolveEdit(s, edit({ recordId: "b2", field: "amount", newValue: "650" })).ok).toBe(true); // unpaid bill
    expect(resolveEdit(s, edit({ field: "category", newValue: "Made Up Category" })).ok).toBe(false);
    expect(resolveEdit(s, edit({ field: "dueDate", newValue: "next week" })).ok).toBe(false);
    expect(resolveEdit(s, edit({ recordId: "nope", field: "notes", newValue: "x" })).ok).toBe(false);
    expect(resolveEdit(s, edit({ kind: "delete" as string, field: "notes" })).ok).toBe(false);
    // Approved statements are locked.
    expect(resolveEdit(s, edit({ table: "aiProposals", recordId: "a2", field: "transactions.0.amount", newValue: "-5" })).ok).toBe(false);
  });

  it("flags a suggestion about a record that came in by email", () => {
    const r = resolveEdit(makeState(), edit({ field: "notes", newValue: "checked" }));
    expect(r.ok && r.fromEmail).toBe(true);
  });

  it("fixes a statement line under review, logs it, and undoes it", () => {
    const s = makeState();
    const { a, log } = actionsFor(s);
    const r = applyEdit(s, a, edit({ table: "aiProposals", recordId: "a1", field: "transactions.0.amount", newValue: "-1350", summary: "Refund is negative" }));
    expect(r.ok).toBe(true);
    const line = () => (s.aiProposals[0].payload as { transactions: { amount: number }[] }).transactions[0];
    expect(line().amount).toBe(-1350);
    expect(log[0]).toMatchObject({ tableName: "aiProposals", field: "transactions.0.amount", oldValue: 1350, newValue: -1350 });
    expect(undoEdit(s, a, log[0])).toEqual({ ok: true });
    expect(line().amount).toBe(1350);
    expect(log[0].undoneAt).toBeTruthy();
    expect(undoEdit(s, a, log[0]).ok).toBe(false); // not twice
  });

  it("recharges a water usage line (not the service charge) and undo removes the invoice", () => {
    const s = makeState();
    const { a, log } = actionsFor(s);
    expect(resolveEdit(s, edit({ kind: "recharge_bill_line", lineIndex: 0, tenantId: "t1" })).ok).toBe(false); // fixed charge
    expect(resolveEdit(s, edit({ kind: "recharge_bill_line", lineIndex: 1, tenantId: "t9" })).ok).toBe(false); // wrong property
    const r = applyEdit(s, a, edit({ kind: "recharge_bill_line", lineIndex: 1, tenantId: "t1" }));
    expect(r.ok).toBe(true);
    expect(s.invoices).toHaveLength(1);
    expect(s.invoices[0]).toMatchObject({ tenantId: "t1", amountDue: 120, chargeType: "Water Usage" });
    expect(s.bills[0].lineItems![1]).toMatchObject({ recharged: true, tenantId: "t1" });
    expect(s.bills[0].tenantRebillStatus).toBe("resolved");
    expect(undoEdit(s, a, log[0])).toEqual({ ok: true });
    expect(s.invoices).toHaveLength(0);
    expect(s.bills[0].lineItems![1].recharged).toBeUndefined();
    expect(s.bills[0].tenantRebillStatus).toBe("pending");
  });

  it("won't undo over a change made since", () => {
    const s = makeState();
    const { a, log } = actionsFor(s);
    applyEdit(s, a, edit({ table: "reminders", recordId: "r1", field: "completed", newValue: "true" }));
    a.updateReminder("r1", { title: "Edited by hand", completed: false });
    expect(undoEdit(s, a, log[0]).ok).toBe(false);
  });
});
