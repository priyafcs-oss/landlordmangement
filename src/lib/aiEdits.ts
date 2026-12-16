import { planRecharge, rechargeChargeType } from "@/lib/recharge";
import { canRechargeLine } from "@/lib/waterSplit";
import { propertyLabel } from "@/lib/format";
import { EXPENSE_CATEGORIES } from "@/lib/types";
import type {
  AiEditLogEntry,
  AiIntakeProposal,
  AppState,
  BillLineItem,
  Expense,
  PropertyBill,
  Reminder,
  RentLedgerProposalPayload,
  Tenant,
  TenantInvoice,
} from "@/lib/types";

/**
 * AI-suggested edits: the assistant can SUGGEST changes to existing records; nothing changes until
 * the landlord clicks Apply on each one (src/components/AiEditList.tsx). Safety rules, all enforced
 * here (whatever the AI sends):
 * - only the fields in EDITABLE below can be changed — nothing else, on no other table;
 * - nothing is ever deleted, and no payment/ledger/rent entry can be created or changed;
 * - every applied change is written to the AI change log with its old value, and can be undone
 *   (Undo refuses if the record has been changed again since);
 * - a suggestion about a record that came in by email is flagged, since email text is written by
 *   whoever sent it.
 */

/** What the AI sends (see RawEdit in supabase/functions/_shared/planSchema.ts). */
export interface RawEdit {
  editId: string;
  kind: string;
  table: string;
  recordId: string;
  field?: string | null;
  newValue?: string | null;
  lineIndex?: number | null;
  tenantId?: string | null;
  summary: string;
  reason?: string | null;
}

type FieldType = "text" | "date" | "boolean" | "category" | "amount" | { oneOf: string[] };

/** The only things the assistant can change. */
export const EDITABLE: Record<"bills" | "expenses" | "reminders" | "tenants", Record<string, FieldType>> = {
  bills: {
    category: "category",
    dueDate: "date",
    issueDate: "date",
    periodStart: "date",
    periodEnd: "date",
    label: "text",
    notes: "text",
    providerName: "text",
    referenceNumber: "text",
    // "resolved" = the landlord has dealt with the water recharge question (e.g. no recharge needed).
    tenantRebillStatus: { oneOf: ["resolved", "pending"] },
    // Only on an unpaid bill — a correction to what's owed, never a payment.
    amount: "amount",
  },
  expenses: { category: "category", itemName: "text", notes: "text" },
  reminders: { completed: "boolean", title: "text", dueDate: "date" },
  tenants: { email: "text", phone: "text" },
};

/** Lines of an agent statement still waiting for review: transactions.3.amount, expenseLines.0.vendor, … */
const STATEMENT_FIELD = /^(transactions|expenseLines)\.(\d+)\.(amount|description|date|tenantName|vendor)$/;

/** A checked edit, ready to show and apply. */
export interface ResolvedEdit {
  raw: RawEdit;
  ok: true;
  /** Which record, in words: "Water bill · Junee St · due 24 Nov 2025". */
  recordLabel: string;
  fieldLabel: string;
  before: unknown;
  after: unknown;
  /** The record (or the statement it sits on) arrived by email — its text came from the sender. */
  fromEmail: boolean;
}
export interface RejectedEdit {
  raw: RawEdit;
  ok: false;
  why: string;
}

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

function coerce(type: FieldType, value: string | null | undefined): { ok: true; value: unknown } | { ok: false; why: string } {
  const v = (value ?? "").trim();
  if (typeof type === "object") return type.oneOf.includes(v) ? { ok: true, value: v } : { ok: false, why: `must be one of ${type.oneOf.join(", ")}` };
  switch (type) {
    case "text":
      return v.length <= 500 ? { ok: true, value: v || undefined } : { ok: false, why: "text too long" };
    case "date":
      return isDate(v) ? { ok: true, value: v } : { ok: false, why: "not a valid date (YYYY-MM-DD)" };
    case "boolean":
      return v === "true" || v === "false" ? { ok: true, value: v === "true" } : { ok: false, why: "must be true or false" };
    case "category":
      return (EXPENSE_CATEGORIES as readonly string[]).includes(v) ? { ok: true, value: v } : { ok: false, why: `"${v}" isn't a category in this app` };
    case "amount": {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 && n < 10_000_000 ? { ok: true, value: Math.round(n * 100) / 100 } : { ok: false, why: "not a valid amount" };
    }
  }
}

const shortDate = (iso?: string) => (iso ? new Date(iso + "T00:00:00Z").toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");

function billLabel(state: AppState, b: PropertyBill): string {
  const prop = state.properties.find((p) => p.id === b.propertyId);
  return [`${b.billType} bill`, b.providerName, prop ? propertyLabel(prop) : undefined, b.dueDate ? `due ${shortDate(b.dueDate)}` : undefined]
    .filter(Boolean)
    .join(" · ");
}

function find(state: AppState, table: string, id: string): unknown {
  const rows = (state as unknown as Record<string, unknown>)[table];
  return Array.isArray(rows) ? rows.find((r) => (r as { id?: string }).id === id) : undefined;
}

/** Checks one suggested edit against the rules and the current data. */
export function resolveEdit(state: AppState, raw: RawEdit): ResolvedEdit | RejectedEdit {
  const reject = (why: string): RejectedEdit => ({ raw, ok: false, why });

  if (raw.kind === "recharge_bill_line") {
    if (raw.table !== "bills") return reject("recharges only apply to bills");
    const b = find(state, "bills", raw.recordId) as PropertyBill | undefined;
    if (!b) return reject("that bill isn't in your data");
    const i = raw.lineIndex ?? -1;
    const line = b.lineItems?.[i];
    if (!line) return reject("that bill has no such line");
    if (line.recharged) return reject("that line has already been recharged");
    if (!canRechargeLine(b.billType, line.category ?? b.billType, line.description)) return reject("that line is a fixed charge, not usage — it can't be recharged");
    const tenant = state.tenants.find((t) => t.id === raw.tenantId);
    if (!tenant || tenant.propertyId !== b.propertyId) return reject("pick a tenant at this bill's property");
    if (!(line.amount > 0)) return reject("that line has no amount");
    return {
      raw,
      ok: true,
      recordLabel: billLabel(state, b),
      fieldLabel: `Recharge "${line.description}" to tenant`,
      before: "Not recharged",
      after: `Invoice ${tenant.name} $${line.amount.toFixed(2)}`,
      fromEmail: b.source === "Email",
    };
  }

  if (raw.kind !== "update_field" || !raw.field) return reject("unsupported change");

  if (raw.table === "aiProposals") {
    const p = find(state, "aiProposals", raw.recordId) as AiIntakeProposal | undefined;
    if (!p) return reject("that statement isn't in your data");
    if (p.kind !== "rent_ledger" || p.status !== "pending") return reject("only agent statements still waiting for review can be edited");
    const m = STATEMENT_FIELD.exec(raw.field);
    if (!m) return reject(`"${raw.field}" can't be changed on a statement`);
    const [, section, idx, key] = m;
    const payload = p.payload as RentLedgerProposalPayload;
    const lines = (section === "transactions" ? payload.transactions : payload.expenseLines) as unknown as Record<string, unknown>[] | undefined;
    const line = lines?.[Number(idx)];
    if (!line) return reject("that statement has no such line");
    if (key === "vendor" && section !== "expenseLines") return reject("only deductions have a vendor");
    let value: unknown = raw.newValue ?? "";
    if (key === "amount") {
      const n = Number(raw.newValue);
      // Negative is allowed here: a refund line is money going the other way.
      if (!Number.isFinite(n) || n === 0 || Math.abs(n) >= 10_000_000) return reject("not a valid amount");
      value = Math.round(n * 100) / 100;
    } else if (key === "date") {
      if (!isDate(String(value))) return reject("not a valid date (YYYY-MM-DD)");
    } else if (String(value).length > 500) return reject("text too long");
    const what = String(line.description ?? line.vendor ?? "line");
    return {
      raw,
      ok: true,
      recordLabel: `Agent statement ${p.sourceFileName ?? ""} (waiting for review) · ${section === "transactions" ? "income" : "deduction"} line ${Number(idx) + 1}: ${what}`,
      fieldLabel: key,
      before: line[key],
      after: value,
      fromEmail: !!p.sourceSubject || !!p.sourceEmailBody,
    };
  }

  const fields = EDITABLE[raw.table as keyof typeof EDITABLE];
  if (!fields) return reject(`the assistant can't change ${raw.table}`);
  const type = fields[raw.field];
  if (!type) return reject(`"${raw.field}" can't be changed by the assistant`);
  const record = find(state, raw.table, raw.recordId) as Record<string, unknown> | undefined;
  if (!record) return reject("that record isn't in your data");
  const c = coerce(type, raw.newValue);
  if (!c.ok) return reject(c.why);
  if (raw.table === "bills" && raw.field === "amount" && (record as unknown as PropertyBill).status !== "Unpaid") {
    return reject("amounts can only be corrected on an unpaid bill");
  }
  if (record[raw.field] === c.value) return reject("already set to that");

  let recordLabel = raw.recordId;
  let fromEmail = false;
  if (raw.table === "bills") {
    recordLabel = billLabel(state, record as unknown as PropertyBill);
    fromEmail = (record as unknown as PropertyBill).source === "Email";
  } else if (raw.table === "expenses") {
    const e = record as unknown as Expense;
    const prop = state.properties.find((p) => p.id === e.propertyId);
    recordLabel = [e.itemName, `$${e.cost}`, shortDate(e.date), prop ? propertyLabel(prop) : undefined].filter(Boolean).join(" · ");
    fromEmail = e.source === "email_auto";
  } else if (raw.table === "reminders") {
    recordLabel = `Reminder: ${(record as unknown as Reminder).title}`;
  } else if (raw.table === "tenants") {
    recordLabel = `Tenant: ${(record as unknown as Tenant).name}`;
  }
  return { raw, ok: true, recordLabel, fieldLabel: raw.field, before: record[raw.field], after: c.value, fromEmail };
}

/** The store functions applying/undoing needs — passed in so this stays testable. */
export interface EditActions {
  updateBill: (id: string, b: Partial<PropertyBill>) => void;
  updateExpense: (id: string, e: Partial<Expense>) => void;
  updateReminder: (id: string, r: Partial<Reminder>) => void;
  updateTenant: (id: string, t: Partial<Tenant>) => void;
  updateProposal: (id: string, patch: Partial<AiIntakeProposal>) => void;
  addInvoice: (i: Omit<TenantInvoice, "id">) => string;
  deleteInvoice: (id: string) => void;
  addAiEditLog: (e: Omit<AiEditLogEntry, "id">) => void;
  updateAiEditLog: (id: string, patch: Partial<AiEditLogEntry>) => void;
}

function setField(a: EditActions, table: string, id: string, field: string, value: unknown) {
  const patch = { [field]: value === undefined ? null : value };
  if (table === "bills") a.updateBill(id, patch as Partial<PropertyBill>);
  else if (table === "expenses") a.updateExpense(id, patch as Partial<Expense>);
  else if (table === "reminders") a.updateReminder(id, patch as Partial<Reminder>);
  else if (table === "tenants") a.updateTenant(id, patch as Partial<Tenant>);
  else throw new Error(`Can't change ${table}`);
}

function setStatementField(state: AppState, a: EditActions, id: string, path: string, value: unknown) {
  const p = find(state, "aiProposals", id) as AiIntakeProposal | undefined;
  const m = STATEMENT_FIELD.exec(path);
  if (!p || !m) throw new Error("Statement not found");
  const [, section, idx, key] = m;
  const payload = structuredClone(p.payload) as RentLedgerProposalPayload;
  const lines = (section === "transactions" ? payload.transactions : payload.expenseLines) as unknown as Record<string, unknown>[];
  lines[Number(idx)] = { ...lines[Number(idx)], [key]: value };
  a.updateProposal(id, { payload });
}

/** Applies a checked edit (re-checked against the latest data first) and logs it. */
export function applyEdit(state: AppState, a: EditActions, raw: RawEdit): ResolvedEdit | RejectedEdit {
  const r = resolveEdit(state, raw);
  if (!r.ok) return r;
  const base = { tableName: raw.table, recordId: raw.recordId, summary: raw.summary, reason: raw.reason ?? null };

  if (raw.kind === "recharge_bill_line") {
    const b = find(state, "bills", raw.recordId) as PropertyBill;
    const i = raw.lineIndex!;
    const line = b.lineItems![i];
    const plan = planRecharge({
      wanted: true,
      tenantId: raw.tenantId!,
      chargeType: rechargeChargeType(b.billType),
      amount: line.amount,
      date: b.issueDate || b.dueDate,
      description: line.description || b.billType,
    });
    const invoiceId = plan.invoice ? a.addInvoice(plan.invoice) : undefined;
    const lineItems: BillLineItem[] = b.lineItems!.map((li, j) =>
      j === i ? { ...li, rechargeToTenant: true, tenantId: raw.tenantId!, recharged: true } : li,
    );
    a.updateBill(b.id, { lineItems, ...(b.tenantRebillStatus === "pending" ? { tenantRebillStatus: "resolved" as const } : {}) });
    a.addAiEditLog({
      ...base,
      kind: "recharge_bill_line",
      field: `lineItems.${i}`,
      oldValue: { lineItems: b.lineItems, tenantRebillStatus: b.tenantRebillStatus ?? null },
      newValue: { lineItems },
      extra: invoiceId ? { invoiceId } : null,
    });
    return r;
  }

  if (raw.table === "aiProposals") setStatementField(state, a, raw.recordId, raw.field!, r.after);
  else setField(a, raw.table, raw.recordId, raw.field!, r.after);
  a.addAiEditLog({ ...base, kind: "update_field", field: raw.field, oldValue: r.before ?? null, newValue: r.after ?? null });
  return r;
}

/** Puts a logged change back — only if the record still holds what the AI set (otherwise it's been
 * changed again since, and undoing would overwrite that). */
export function undoEdit(state: AppState, a: EditActions, entry: AiEditLogEntry): { ok: true } | { ok: false; why: string } {
  if (entry.undoneAt) return { ok: false, why: "already undone" };
  const same = (x: unknown, y: unknown) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);

  if (entry.kind === "recharge_bill_line") {
    const b = find(state, "bills", entry.recordId) as PropertyBill | undefined;
    if (!b) return { ok: false, why: "that bill no longer exists" };
    const was = entry.oldValue as { lineItems?: BillLineItem[]; tenantRebillStatus?: PropertyBill["tenantRebillStatus"] | null };
    const now = entry.newValue as { lineItems?: BillLineItem[] };
    if (!same(b.lineItems, now.lineItems)) return { ok: false, why: "the bill has been changed since — undo it there" };
    if (entry.extra?.invoiceId) a.deleteInvoice(entry.extra.invoiceId);
    // null (not undefined) so the database write actually clears it.
    a.updateBill(b.id, { lineItems: was.lineItems, tenantRebillStatus: (was.tenantRebillStatus ?? null) as PropertyBill["tenantRebillStatus"] });
  } else if (entry.tableName === "aiProposals") {
    const p = find(state, "aiProposals", entry.recordId) as AiIntakeProposal | undefined;
    const m = STATEMENT_FIELD.exec(entry.field ?? "");
    if (!p || !m) return { ok: false, why: "that statement no longer exists" };
    if (p.status !== "pending") return { ok: false, why: "the statement has been approved since — fix it from its records" };
    const lines = (m[1] === "transactions" ? (p.payload as RentLedgerProposalPayload).transactions : (p.payload as RentLedgerProposalPayload).expenseLines) as unknown as Record<string, unknown>[];
    if (!same(lines?.[Number(m[2])]?.[m[3]], entry.newValue)) return { ok: false, why: "that line has been changed since" };
    setStatementField(state, a, entry.recordId, entry.field!, entry.oldValue ?? undefined);
  } else {
    const record = find(state, entry.tableName, entry.recordId) as Record<string, unknown> | undefined;
    if (!record) return { ok: false, why: "that record no longer exists" };
    if (!same(record[entry.field!], entry.newValue)) return { ok: false, why: "it has been changed since — undo it there" };
    setField(a, entry.tableName, entry.recordId, entry.field!, entry.oldValue ?? undefined);
  }
  a.updateAiEditLog(entry.id, { undoneAt: new Date().toISOString() });
  return { ok: true };
}
