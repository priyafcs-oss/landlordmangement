import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildReminderViews } from "@/lib/dashboardReminders";
import type { LedgerEntry, Reminder, Tenant, TenantInvoice } from "@/lib/types";

const tenant = {
  id: "t1",
  propertyId: "p1",
  leaseStart: "2026-10-03",
  paidUpToDate: "2026-10-02",
  rentAmount: 700,
  rentFrequency: "Weekly",
} as unknown as Tenant;

const invoice = (id: string, description: string, amountDue = 50) =>
  ({ id, tenantId: "t1", chargeType: "Other", amountDue, dateIssued: "2026-10-05", dueDate: "2026-10-19", description }) as TenantInvoice;

const base = { tenants: [tenant], ledger: [] as LedgerEntry[], rentChanges: [], reminders: [] as Reminder[] };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 6, 12)); // 6 Oct 2026 — one rent cycle charged
});
afterEach(() => vi.useRealTimers());

describe("buildReminderViews", () => {
  it("shows each unpaid invoice as an open reminder", () => {
    const views = buildReminderViews({ ...base, invoices: [invoice("i1", "Increase in Bond amount")] });
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ kind: "invoice", id: "i1", title: "Increase in Bond amount", completed: false, propertyId: "p1" });
  });

  it("a dismissed invoice reminder stays gone", () => {
    const dismissed = { id: "r1", source: "invoice", title: "", invoiceId: "i1", completed: false, dismissed: true } as Reminder;
    const views = buildReminderViews({ ...base, reminders: [dismissed], invoices: [invoice("i1", "Lawn mowing")] });
    expect(views).toHaveLength(0);
  });

  it("a marked-done invoice reminder reads as completed", () => {
    const done = { id: "r1", source: "invoice", title: "", invoiceId: "i1", completed: true, dismissed: false } as Reminder;
    expect(buildReminderViews({ ...base, reminders: [done], invoices: [invoice("i1", "Lawn mowing")] })[0].completed).toBe(true);
  });

  it("closes an invoice reminder automatically once the tenant has paid it", () => {
    // Week's rent $700 + $50 invoice, paid $750 → invoice settled.
    const ledger = [{ id: "l1", tenantId: "t1", date: "2026-10-05", type: "Rent Payment", description: "", debit: 0, credit: 750 } as LedgerEntry];
    const v = buildReminderViews({ ...base, ledger, invoices: [invoice("i1", "Lawn mowing", 50)] })[0];
    expect(v).toMatchObject({ completed: true, paid: true });
  });

  it("includes manual reminders", () => {
    const manual = { id: "m1", source: "manual", title: "Smoke alarm check", completed: false, dismissed: false, dueDate: "2026-11-01" } as Reminder;
    expect(buildReminderViews({ ...base, reminders: [manual], invoices: [] })).toEqual([
      expect.objectContaining({ kind: "manual", id: "m1", title: "Smoke alarm check", dueDate: "2026-11-01" }),
    ]);
  });
});
