import { describe, expect, it } from "vitest";
import { findStatementGaps, matchStatementLines, missingStatementLines, statementDiscrepancy } from "@/lib/statementReconcile";
import type { AiIntakeProposal, RentLedgerProposalPayload } from "@/lib/types";

const fee = (amount: number, date = "2024-04-02", description = "Management Fee") => ({ vendor: "Management", amount, date, description, category: "management_fees" });
const rent = (amount: number, date: string) => ({ amount, date, description: "Rent", tenantName: "Emilia" });
const statement = (payload: Partial<RentLedgerProposalPayload>) =>
  ({ id: "s", kind: "rent_ledger", status: "applied", sourceFileName: "S.pdf", payload: { transactions: [], expenseLines: [], ...payload } }) as unknown as AiIntakeProposal;

describe("statementDiscrepancy — Junee St statements", () => {
  it("#8: a rent line corrected at review ($530.89 → $530) isn't a gap", () => {
    const s = statement({
      transactions: [rent(550, "2024-08-11"), rent(550, "2024-08-15"), rent(530.89, "2024-08-26"), rent(550, "2024-08-30"), rent(900, "2024-08-23")],
      expenseLines: [fee(404, "2024-09-01")],
      netToOwner: 2676,
    });
    const posted = {
      in: [550, 550, 530, 550, 900].map((a, i) => ({ amount: a, date: ["2024-08-11", "2024-08-15", "2024-08-26", "2024-08-30", "2024-08-23"][i] })),
      out: [{ amount: 404, date: "2024-09-01" }],
    };
    expect(statementDiscrepancy(s, posted)).toBeNull();
  });

  it("#9: names the $440 handyman invoice that was never recorded", () => {
    const fees = [1.5, 27.5, 27.5, 27.5, 27.5, 45, 45];
    const s = statement({
      transactions: [rent(4030, "2024-09-03")],
      expenseLines: [{ vendor: "PATRICK HANDYMAN SERVICES", amount: 440, date: "2024-09-10", description: "PATRICK HANDYMAN SERVICES (Inv: 00440)", category: "maintenance" }, ...fees.map((a) => fee(a, "2024-10-01"))],
      netToOwner: 3388.5,
    });
    const d = statementDiscrepancy(s, { in: [{ amount: 4030, date: "2024-09-03" }], out: fees.map((a) => ({ amount: a, date: "2024-10-01" })) });
    expect(d?.missing).toEqual([{ kind: "out", label: "PATRICK HANDYMAN SERVICES (Inv: 00440)", date: "2024-09-10", amount: 440 }]);
    expect(d?.postedOut).toBeCloseTo(201.5, 2);
  });

  it("#3: names the $15 fee and the second of two identical $38 fees", () => {
    const stated = [15, 27.5, 27.5, 27.5, 30, 3.5, 38, 38];
    const recorded = [27.5, 27.5, 27.5, 30, 3.5, 38];
    const s = statement({
      transactions: [rent(4140, "2024-03-05")],
      expenseLines: [...stated.map((a) => fee(a)), { vendor: "SUCCESS ENTERPRISE", amount: 300, date: "2024-03-21", description: "SUCCESS ENTERPRISE (Inv: 32)", category: "maintenance" }],
      netToOwner: 3633,
    });
    const d = statementDiscrepancy(s, {
      in: [{ amount: 4140, date: "2024-03-05" }],
      out: [...recorded.map((a) => ({ amount: a, date: "2024-04-02" })), { amount: 300, date: "2024-03-21" }],
    });
    expect(d?.missing.map((m) => m.amount)).toEqual([15, 38]);
  });

  it("ignores statements that aren't applied", () => {
    expect(statementDiscrepancy({ ...statement({ expenseLines: [fee(10)] }), status: "pending" } as AiIntakeProposal, undefined)).toBeNull();
  });
});

describe("matchStatementLines", () => {
  it("counts identical lines one by one (4 × $27.50 with 3 recorded → one missing)", () => {
    const lines = [27.5, 27.5, 27.5, 27.5].map((a) => ({ amount: a, date: "2024-04-02" }));
    const posted = [27.5, 27.5, 27.5].map((a) => ({ amount: a, date: "2024-04-02" }));
    expect(matchStatementLines(lines, posted)).toEqual([true, true, true, false]);
  });

  it("doesn't let one recorded line stand in for a different-sized one", () => {
    expect(matchStatementLines([{ amount: 15, date: "2024-04-02" }], [{ amount: 30, date: "2024-04-02" }])).toEqual([false]);
  });

  it("lists missing income lines too", () => {
    const missing = missingStatementLines(
      { transactions: [rent(550, "2024-08-11"), rent(550, "2024-08-18")], expenseLines: [] } as unknown as RentLedgerProposalPayload,
      { in: [{ amount: 550, date: "2024-08-11" }], out: [] },
    );
    expect(missing).toEqual([{ kind: "in", label: "Rent", date: "2024-08-18", amount: 550 }]);
  });
});

describe("reopening statement #3", () => {
  it("marks exactly the $15 fee and the second $38 fee as not yet recorded", () => {
    const lines = [15, 27.5, 27.5, 27.5, 30, 3.5, 38, 38].map((a) => ({ amount: a, date: "2024-04-02" }));
    const posted = [38, 27.5, 27.5, 3.5, 27.5, 30].map((a) => ({ amount: a, date: "2024-04-02" }));
    const recorded = matchStatementLines(lines, posted);
    expect(lines.filter((_, i) => !recorded[i]).map((l) => l.amount)).toEqual([15, 38]);
  });
});

describe("findStatementGaps", () => {
  const p = (start: string, end: string) => ({ start, end });

  it("ignores statements that join end-to-start or overlap by a day", () => {
    expect(findStatementGaps([p("2024-08-01", "2024-08-31"), p("2024-08-31", "2024-10-01"), p("2024-10-01", "2024-11-01")], "2024-11-20")).toEqual([]);
  });

  it("finds a missing stretch between statements (Junee: Nov 2024 → Aug 2026)", () => {
    const gaps = findStatementGaps([p("2024-10-01", "2024-11-01"), p("2026-08-01", "2026-08-16"), p("2026-08-16", "2026-08-31")], "2026-09-20");
    expect(gaps).toEqual([{ from: "2024-11-02", to: "2026-07-31" }]);
  });

  it("flags a trailing gap once the last statement is well overdue", () => {
    expect(findStatementGaps([p("2026-08-16", "2026-08-31")], "2026-12-17")).toEqual([{ from: "2026-09-01", to: "2026-12-17", trailing: true }]);
    expect(findStatementGaps([p("2026-11-01", "2026-11-30")], "2026-12-17")).toEqual([]);
  });

  it("skips statements with no period", () => {
    expect(findStatementGaps([{ start: undefined, end: undefined }], "2026-12-17")).toEqual([]);
  });
});

describe("findStatementGaps with a misread statement period (Junee #26)", () => {
  it("doesn't let a 3-year 'statement' hide the gaps it spans", () => {
    const gaps = findStatementGaps(
      [
        { start: "2024-10-01", end: "2024-11-01" }, // #10
        { start: "2022-12-25", end: "2025-12-29" }, // #26, misread start
        { start: "2025-05-03", end: "2025-05-31" }, // #17
        { start: "2025-12-29", end: "2026-01-13" }, // #27
      ],
      "2026-01-20",
    );
    expect(gaps).toEqual([
      { from: "2024-11-02", to: "2025-05-02" },
      { from: "2025-06-01", to: "2025-11-27" },
    ]);
  });
});
