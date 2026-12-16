import { describe, expect, it } from "vitest";
import {
  isRefundDeductionLine,
  isRefundIncomeLine,
  missingStatementLines,
  signStatementRefunds,
} from "@/lib/statementReconcile";
import { rentSpans } from "@/lib/fyBillTracker";
import type { LedgerEntry, RentLedgerProposalPayload, Tenant } from "@/lib/types";

// Junee St, Nov 2025 agent statement — two rent refunds and two management-fee refunds, as read
// (every amount positive). The statement pays the owner $1,304.87.
const tx = [
  { date: "2025-11-06", amount: 600, description: "Rent - Paid to 05/11/2025 (Effective 11/11/2025)", tenantName: "EMILIA THOMPSON and JARROD KITCHENER" },
  { date: "2025-11-12", amount: 700, description: "Rent - Paid from 06/11/2025 to 19/11/2025 (Effective 19/11/2025)", tenantName: "EMILIA THOMPSON and JARROD KITCHENER" },
  { date: "2025-11-19", amount: 650, description: "Rent - Paid from 20/11/2025 to 26/11/2025 (Effective 26/11/2025)", tenantName: "EMILIA THOMPSON and JARROD KITCHENER" },
  { date: "2025-11-28", amount: 73.57, description: "Refund Rent - Paid to 03/12/2025 (Effective 03/12/2025)", tenantName: "PETER SCHULZE" },
  { date: "2025-11-28", amount: 1350, description: "Rent - Paid from 29/11/2025 to 19/12/2025 (Effective 24/12/2025)", tenantName: "PETER SCHULZE" },
  { date: "2025-11-28", amount: 1350, description: "Refund Rent - Paid to 03/12/2025 (Effective 03/12/2025)", tenantName: "PETER SCHULZE" },
  { date: "2025-11-30", amount: 1060, description: "Rent - Paid from 30/11/2025 to 13/12/2025 (Effective 13/12/2025)", tenantName: "JASPREET SINGH & RAMANDEEP KAUR" },
  { date: "2025-11-30", amount: 530, description: "Rent - Paid from 14/12/2025 to 20/12/2025 (Effective 20/12/2025)", tenantName: "JASPREET SINGH & RAMANDEEP KAUR" },
];
const fee = (amount: number, description: string, date = "2025-11-30", vendor = "Vibrant Realtors") => ({
  vendor, amount, date, description, category: "management_fees", tenantName: "",
});
const exp = [
  fee(443.24, "WATER (GST Paid: $0.00)", "2025-11-24", "Sydney Water Corporation"),
  fee(638.95, "COUNICL (GST Paid: $0.00)", "2025-11-30", "Blacktown council"),
  fee(30, "Management Fee (GST Paid: $2.73)"),
  fee(32.5, "Management Fee (GST Paid: $2.95)"),
  fee(35, "Management Fee (GST Paid: $3.18)"),
  fee(3.68, "Refund of Management Fee (GST Paid: $0.33)", "2025-11-28"),
  fee(67.5, "Refund of Management Fee (GST Paid: $6.14)", "2025-11-28"),
  fee(67.5, "Management Fee (GST Paid: $6.14)"),
  fee(66, "Administration Fee (GST Paid: $6.00)"),
  fee(583, "Letting Fee (GST Paid: $53.00)"),
  fee(23.85, "Management Fee (GST Paid: $2.17)"),
  fee(47.7, "Management Fee (GST Paid: $4.34)"),
  fee(199, "Realestate.com.au Advertising (GST Paid: $18.09)", "2025-11-30", "Realestate.com.au"),
  fee(66, "Tenancy Agreement Preparation Fee (GST Paid: $6.00)"),
];
const sum = (xs: { amount: number }[]) => Math.round(xs.reduce((s, x) => s + x.amount, 0) * 100) / 100;

describe("agent statement refunds", () => {
  it("signs the Junee St refunds negative so the net matches the statement's $1,304.87", () => {
    // As read, refunds counted as money in / extra fees: $4,009.65.
    expect(Math.round((sum(tx) - sum(exp)) * 100) / 100).toBe(4009.65);
    const signed = signStatementRefunds(tx, exp);
    expect(signed.transactions.filter((t) => t.amount < 0).map((t) => t.amount)).toEqual([-73.57, -1350]);
    expect(signed.expenseLines.filter((e) => e.amount < 0).map((e) => e.amount)).toEqual([-3.68, -67.5]);
    expect(sum(signed.transactions)).toBe(3466.43);
    expect(sum(signed.expenseLines)).toBe(2161.56);
    expect(Math.round((sum(signed.transactions) - sum(signed.expenseLines)) * 100) / 100).toBe(1304.87);
  });

  it("is idempotent — a refund the reader already gave as negative stays negative", () => {
    const once = signStatementRefunds(tx, exp);
    const twice = signStatementRefunds(once.transactions, once.expenseLines);
    expect(sum(twice.transactions)).toBe(3466.43);
    expect(sum(twice.expenseLines)).toBe(2161.56);
  });

  it("only treats real refund wording as a refund", () => {
    expect(isRefundIncomeLine("Rent - Paid from 29/11/2025 to 19/12/2025")).toBe(false);
    expect(isRefundIncomeLine("Dishonoured payment")).toBe(true);
    // Money the agent received back for the owner is genuine income.
    expect(isRefundIncomeLine("Council rates refund")).toBe(false);
    expect(isRefundDeductionLine("Management Fee (GST Paid: $6.14)")).toBe(false);
    expect(isRefundDeductionLine("Letting fee reversal")).toBe(true);
  });

  it("matches posted refunds against the statement's refund lines (nothing reported missing)", () => {
    const payload = { transactions: tx, expenseLines: exp } as unknown as RentLedgerProposalPayload;
    const signed = signStatementRefunds(tx, exp);
    const missing = missingStatementLines(payload, {
      in: signed.transactions.map((t) => ({ amount: t.amount, date: t.date })),
      out: signed.expenseLines.map((e) => ({ amount: e.amount, date: e.date })),
    });
    expect(missing).toEqual([]);
  });
});

describe("rent tracker with refunds", () => {
  it("a payment refunded in full counts for nothing", () => {
    const tenant = { id: "peter", name: "Peter", rentAmount: 450, rentFrequency: "Weekly" } as Tenant;
    const entry = (id: string, credit: number, description: string) =>
      ({ id, tenantId: "peter", date: "2025-11-28", type: "Rent Payment", description, debit: 0, credit, source: "agent_statement" }) as LedgerEntry;
    const spans = rentSpans(
      [
        entry("pay", 1350, "Rent - Paid from 29/11/2025 to 19/12/2025 (Effective 24/12/2025)"),
        entry("ref", -1350, "Refund Rent - Paid to 03/12/2025 (Effective 03/12/2025)"),
      ],
      [tenant],
    );
    expect(spans).toEqual([]);
  });
});
