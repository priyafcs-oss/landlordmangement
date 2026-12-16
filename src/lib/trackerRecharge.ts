import { buildTenantLedger } from "@/lib/calculations";
import type {
  Expense,
  LedgerEntry,
  PropertyBill,
  RentChange,
  Tenant,
  TenantInvoice,
} from "@/lib/types";

/** Where a bill (or the payments in one tracker slot) stands with the tenant:
 * - paid / part / unpaid: recharged, and how much of the tenant invoice(s) has been paid;
 * - invoiced: recharged, but the invoice can't be found (deleted, or edited since) to read its status;
 * - not_invoiced: a water bill with no recharge yet, still waiting on that decision;
 * - no_recharge: the landlord looked at it and chose not to recharge. */
export type RechargeState =
  "paid" | "part" | "unpaid" | "invoiced" | "not_invoiced" | "no_recharge";

export interface RechargeInfo {
  state: RechargeState;
  /** Total invoiced to the tenant (0 when nothing was). */
  amount: number;
  invoices: TenantInvoice[];
}

type InvoiceStatus = "Paid" | "Part paid" | "Unpaid";

/** Each invoice's status on its tenant's one account (payments applied oldest charge first) —
 * the same figure the Rental Hub ledger shows. */
export function invoiceStatusMap(
  tenants: Tenant[],
  ledger: LedgerEntry[],
  invoices: TenantInvoice[],
  rentChanges: RentChange[] = [],
): Map<string, InvoiceStatus> {
  const out = new Map<string, InvoiceStatus>();
  const withInvoices = new Set(invoices.map((i) => i.tenantId));
  for (const t of tenants) {
    if (!withInvoices.has(t.id)) continue;
    // A tenant the ledger can't be worked out for (e.g. no lease start on file) just leaves their
    // invoices without a paid status — the dashboard must still render.
    try {
      const { rows } = buildTenantLedger(t, ledger, invoices, rentChanges);
      for (const r of rows) if (r.invoiceId && r.invoiceStatus) out.set(r.invoiceId, r.invoiceStatus);
    } catch {
      /* status unknown */
    }
  }
  return out;
}

interface RechargedItem {
  key: string;
  tenantId: string;
  amount: number;
  description: string;
  date?: string;
}

/** The recharged lines of a bill — one tenant invoice was raised per line (see planBillLines). */
function billItems(b: PropertyBill): RechargedItem[] {
  return (b.lineItems ?? [])
    .map((li, i) => ({ li, i }))
    .filter(({ li }) => li.recharged && li.tenantId)
    .map(({ li, i }) => ({
      key: `bill:${b.id}:${i}`,
      tenantId: li.tenantId!,
      amount: li.amount,
      description: li.description,
      date: b.issueDate,
    }));
}

function expenseItems(e: Expense): RechargedItem[] {
  return e.recharged && e.tenantId
    ? [
        {
          key: `exp:${e.id}`,
          tenantId: e.tenantId,
          amount: e.cost,
          description: e.itemName,
          date: e.date,
        },
      ]
    : [];
}

/**
 * Pairs every recharged bill line / expense with the tenant invoice it raised. Invoices carry no
 * link back to the bill, so they're matched on what was copied onto them at the time: same tenant,
 * same amount and the line's description, preferring one issued on the bill's date. Each invoice
 * is used once, so two identical charges can't both claim the same invoice.
 */
export function matchRechargeInvoices(
  bills: PropertyBill[],
  expenses: Expense[],
  invoices: TenantInvoice[],
): Map<string, TenantInvoice> {
  const items = [...bills.flatMap(billItems), ...expenses.flatMap(expenseItems)];
  const used = new Set<string>();
  const out = new Map<string, TenantInvoice>();
  const fits = (inv: TenantInvoice, it: RechargedItem) =>
    !used.has(inv.id) &&
    inv.tenantId === it.tenantId &&
    Math.abs(inv.amountDue - it.amount) < 0.005 &&
    (inv.description ?? "").trim() === (it.description ?? "").trim();
  // Exact-date matches first, so a looser match can't take an invoice another line fits better.
  for (const strict of [true, false]) {
    for (const it of items) {
      if (out.has(it.key)) continue;
      const inv = invoices.find((x) => fits(x, it) && (!strict || x.dateIssued === it.date));
      if (inv) {
        used.add(inv.id);
        out.set(it.key, inv);
      }
    }
  }
  return out;
}

/** Where the bills and payments in one slot stand with the tenant, or undefined when there's
 * nothing to say (nothing recharged, and not a water bill awaiting that decision). */
export function slotRecharge(
  bills: PropertyBill[],
  expenses: Expense[],
  matched: Map<string, TenantInvoice>,
  statuses: Map<string, InvoiceStatus>,
  opts: { isWater: boolean; hasTenant: boolean },
): RechargeInfo | undefined {
  const items = [...bills.flatMap(billItems), ...expenses.flatMap(expenseItems)];
  if (items.length > 0) {
    const invoices = items.map((it) => matched.get(it.key)).filter((x): x is TenantInvoice => !!x);
    const amount = items.reduce((s, it) => s + (matched.get(it.key)?.amountDue ?? it.amount), 0);
    if (invoices.length < items.length || invoices.some((i) => !statuses.has(i.id))) {
      return { state: "invoiced", amount, invoices };
    }
    const st = invoices.map((i) => statuses.get(i.id)!);
    const state: RechargeState = st.every((s) => s === "Paid")
      ? "paid"
      : st.some((s) => s !== "Unpaid")
        ? "part"
        : "unpaid";
    return { state, amount, invoices };
  }
  if (!opts.isWater || !opts.hasTenant || bills.length + expenses.length === 0) return undefined;
  // A water bill the landlord has reviewed (opened and saved, or said "no recharge needed")
  // without recharging it was a deliberate choice; anything else is still waiting on it.
  const reviewed = bills.length > 0 && bills.every((b) => b.tenantRebillStatus === "resolved");
  return { state: reviewed ? "no_recharge" : "not_invoiced", amount: 0, invoices: [] };
}

export interface SlotDocument {
  label: string;
  fileName?: string;
  fileData: string;
}

/** Every distinct document behind a slot: the bill itself, a receipt/invoice on a payment, or the
 * agent statement a payment or rent receipt was read off. */
export function slotDocuments(slot: {
  bills: PropertyBill[];
  expenses: Expense[];
  ledger?: LedgerEntry[];
}): SlotDocument[] {
  const out: SlotDocument[] = [];
  const seen = new Set<string>();
  const add = (
    label: string,
    fileName: string | null | undefined,
    fileData: string | null | undefined,
  ) => {
    if (!fileData || seen.has(fileData)) return;
    seen.add(fileData);
    out.push({ label, fileName: fileName ?? undefined, fileData });
  };
  for (const b of slot.bills)
    add(`${b.billType} bill${b.label ? ` — ${b.label}` : ""}`, b.sourceFileName, b.sourceFileData);
  for (const e of slot.expenses) {
    add("Invoice / receipt", e.invoiceFileName, e.invoiceFileData);
    add(
      e.source === "agent_statement" ? "Agent statement" : "Statement",
      e.sourceFileName,
      e.sourceFileData,
    );
  }
  for (const l of slot.ledger ?? []) {
    add(
      l.source === "agent_statement" ? "Agent statement" : "Statement",
      l.sourceFileName,
      l.sourceFileData,
    );
  }
  return out;
}
