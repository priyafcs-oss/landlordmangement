import type { AiIntakeProposal, RentLedgerProposalPayload } from "@/lib/types";

/** Something recorded from a statement — a ledger credit (money in) or an expense (money out). */
export interface PostedLine {
  amount: number;
  date: string;
}

export interface PostedFromStatement {
  in: PostedLine[];
  out: PostedLine[];
}

export interface MissingLine {
  kind: "in" | "out";
  label: string;
  date: string;
  amount: number;
}

const dayMs = 86_400_000;
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / dayMs;
/** A correction made at review — cents rounding, a misread digit — still counts as the same line. */
const closeAmount = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.01);
const CLOSE_DATE_DAYS = 3;

/** Which of a statement's lines were actually recorded. Each line uses up one recorded record:
 * an exact match (same date, same cent) first — so a statement with identical lines (4 × $27.50
 * management fees) only counts as many as were really recorded — then a close match (amount within
 * max($1, 1%), date within 3 days), so a line corrected at review ($530.89 → $530.00) isn't
 * reported missing. Returns a boolean per line: true = recorded. */
export function matchStatementLines(lines: PostedLine[], posted: PostedLine[]): boolean[] {
  const used = posted.map(() => false);
  const result = lines.map(() => false);
  // Pass 1: exact.
  lines.forEach((line, i) => {
    const j = posted.findIndex((p, k) => !used[k] && p.date === line.date && p.amount.toFixed(2) === line.amount.toFixed(2));
    if (j >= 0) {
      used[j] = true;
      result[i] = true;
    }
  });
  // Pass 2: close, nearest first.
  lines.forEach((line, i) => {
    if (result[i]) return;
    let best = -1;
    let bestScore = Infinity;
    posted.forEach((p, k) => {
      if (used[k] || !closeAmount(p.amount, line.amount) || daysApart(p.date, line.date) > CLOSE_DATE_DAYS) return;
      const score = Math.abs(p.amount - line.amount) + daysApart(p.date, line.date);
      if (score < bestScore) {
        bestScore = score;
        best = k;
      }
    });
    if (best >= 0) {
      used[best] = true;
      result[i] = true;
    }
  });
  return result;
}

/** The statement's lines that never made it into the ledger. */
export function missingStatementLines(payload: RentLedgerProposalPayload, posted: PostedFromStatement): MissingLine[] {
  const { transactions: tx, expenseLines: ex } = signStatementRefunds(payload.transactions ?? [], payload.expenseLines ?? []);
  const txDone = matchStatementLines(tx, posted.in);
  const exDone = matchStatementLines(ex, posted.out);
  return [
    ...tx.flatMap((t, i) => (txDone[i] ? [] : [{ kind: "in" as const, label: t.description || t.tenantName || "Payment", date: t.date, amount: t.amount }])),
    ...ex.flatMap((e, i) =>
      exDone[i] ? [] : [{ kind: "out" as const, label: e.description?.trim() || e.vendor || "Deduction", date: e.date, amount: e.amount }],
    ),
  ];
}

export interface StatementDiscrepancy {
  statedIn: number;
  statedOut: number;
  postedIn: number;
  postedOut: number;
  missing: MissingLine[];
}

/** Flags an applied statement only when lines are genuinely missing: some stated line has no
 * recorded match AND the money recorded doesn't reconcile to the statement's own net to owner. A
 * correction made at review (the statement's figures agree with what was recorded) isn't a gap. */
export function statementDiscrepancy(
  statement: AiIntakeProposal,
  posted: PostedFromStatement | undefined,
): StatementDiscrepancy | null {
  if (statement.status !== "applied" || !statement.sourceFileName) return null;
  const payload = statement.payload as RentLedgerProposalPayload;
  const p = posted ?? { in: [], out: [] };
  const missing = missingStatementLines(payload, p);
  if (missing.length === 0) return null;
  const postedIn = p.in.reduce((s, l) => s + l.amount, 0);
  const postedOut = p.out.reduce((s, l) => s + l.amount, 0);
  if (payload.netToOwner !== undefined && payload.netToOwner !== null) {
    const recordedNet = postedIn - postedOut + (payload.openingBalance ?? 0) - (payload.closingBalance ?? 0);
    if (Math.abs(recordedNet - payload.netToOwner) <= 0.01) return null;
  }
  const signed = signStatementRefunds(payload.transactions ?? [], payload.expenseLines ?? []);
  return {
    statedIn: signed.transactions.reduce((s, t) => s + t.amount, 0),
    statedOut: signed.expenseLines.reduce((s, e) => s + e.amount, 0),
    postedIn,
    postedOut,
    missing,
  };
}

/** "Not recorded from this statement: X $15.00 (2 Apr 2024) · …" — up to 5 lines. */
export function describeMissing(missing: MissingLine[], fmtMoney: (n: number) => string): string {
  const fmtDate = (iso: string) => {
    const d = new Date(iso + "T00:00:00Z");
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  };
  const shown = missing.slice(0, 5).map((m) => `${m.label} ${fmtMoney(m.amount)} (${fmtDate(m.date)})`);
  const more = missing.length > 5 ? ` · +${missing.length - 5} more` : "";
  return `Not recorded from this statement: ${shown.join(" · ")}${more}. Click Open to add ${missing.length === 1 ? "it" : "them"}.`;
}

export interface StatementGap {
  /** First day with no statement. */
  from: string;
  /** Last day with no statement (today for a trailing gap). */
  to: string;
  /** No statement after this one has come in yet — the gap runs to today. */
  trailing?: boolean;
}

const addDaysISO = (iso: string, n: number) =>
  new Date(Date.parse(iso + "T00:00:00Z") + n * dayMs).toISOString().slice(0, 10);

/** Stretches with no agent statement covering them, between the first statement and today.
 * Statements usually join end-to-start or overlap by a day, so a gap only counts once it's longer
 * than `toleranceDays`; a trailing gap only once the last statement is more than `staleDays` old
 * (an agent's next monthly statement simply may not be due yet). Dismissed statements don't count. */
/** Agent statements cover a month or so. One claiming far longer was misread (Junee #26 read as
 * 25 Dec 2022 → 29 Dec 2025) and would hide every gap it spans. */
export const MAX_STATEMENT_SPAN_DAYS = 62;

export function isImplausibleStatementPeriod(start?: string, end?: string): boolean {
  return !!start && !!end && (end < start || daysApart(start, end) > MAX_STATEMENT_SPAN_DAYS);
}

export function findStatementGaps(
  periods: { start?: string; end?: string }[],
  today: string,
  { toleranceDays = 3, staleDays = 45 }: { toleranceDays?: number; staleDays?: number } = {},
): StatementGap[] {
  const spans = periods
    .filter((p): p is { start: string; end: string } => !!p.start && !!p.end)
    // A misread, implausibly long period counts as the month before its end date instead.
    .map((p) => (isImplausibleStatementPeriod(p.start, p.end) ? { start: addDaysISO(p.end, -31), end: p.end } : p))
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  if (spans.length === 0) return [];
  const gaps: StatementGap[] = [];
  let coveredTo = spans[0].end;
  for (const sp of spans.slice(1)) {
    if (daysApart(sp.start, coveredTo) > toleranceDays && sp.start > coveredTo) {
      gaps.push({ from: addDaysISO(coveredTo, 1), to: addDaysISO(sp.start, -1) });
    }
    if (sp.end > coveredTo) coveredTo = sp.end;
  }
  if (today > coveredTo && daysApart(today, coveredTo) > staleDays) {
    gaps.push({ from: addDaysISO(coveredTo, 1), to: today, trailing: true });
  }
  return gaps;
}

/** An income-section line that is money going BACK to the tenant, not rent received: "Refund Rent -
 * Paid to 03/12/2025", "Rent refund", "Reversal of rent", a dishonoured payment. Only rent-type
 * wording counts — a refund the agent RECEIVED (a council overpayment refunded to the owner) is
 * genuine money in and stays positive. */
export function isRefundIncomeLine(description: string | undefined): boolean {
  const d = (description ?? "").toLowerCase();
  if (/\b(dishono(u)?red|reversal|reversed|chargeback)\b/.test(d)) return true;
  return /\brefund(ed)?\b/.test(d) && /\b(rent|bond|payment)\b/.test(d);
}

/** A deduction-section line that hands money BACK to the owner — "Refund of Management Fee",
 * "Fee reversal", "Letting fee credit" — so it reduces the deductions instead of adding to them. */
export function isRefundDeductionLine(description: string | undefined): boolean {
  return /\b(refund(ed)?|reversal|reversed|credit(ed)? back|rebate)\b/i.test(description ?? "");
}

/** Statement lines with refunds signed negative. The statement reader has always been told to give
 * positive amounts, so a refund arrived as "+$1,350" and was added as rent received (or a refunded
 * fee as one more fee). Whatever sign it arrives with, a refund line comes out negative; every
 * other line is left exactly as read. */
export function signStatementRefunds<
  T extends { amount: number; description?: string },
  E extends { amount: number; description?: string; vendor?: string },
>(transactions: T[], expenseLines: E[]): { transactions: T[]; expenseLines: E[] } {
  return {
    transactions: transactions.map((t) =>
      isRefundIncomeLine(t.description) ? { ...t, amount: -Math.abs(t.amount) } : t,
    ),
    expenseLines: expenseLines.map((e) =>
      isRefundDeductionLine(e.description) ? { ...e, amount: -Math.abs(e.amount) } : e,
    ),
  };
}
