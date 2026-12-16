import { useEffect, useRef } from "react";
import { buildTenantLedger } from "@/lib/calculations";
import { useStore } from "@/lib/store";
import type { AppState, Reminder } from "@/lib/types";

/** One line on a reminder list — a manual reminder, or one derived from a tenant invoice. */
export interface ReminderView {
  /** Stable React key. */
  key: string;
  kind: "manual" | "invoice";
  /** The Reminder row id (manual) or the TenantInvoice id (invoice). */
  id: string;
  title: string;
  propertyId?: string;
  tenantId?: string;
  dueDate?: string;
  completed: boolean;
  /** Invoice reminders only: closed automatically because the tenant has paid the invoice. */
  paid?: boolean;
  amount?: number;
  chargeType?: string;
}

/** Ids of invoices fully settled on their tenant's account (payments applied oldest first). */
function paidInvoiceIds(state: Pick<AppState, "tenants" | "ledger" | "invoices" | "rentChanges">): Set<string> {
  const paid = new Set<string>();
  const tenantIds = new Set(state.invoices.map((i) => i.tenantId));
  for (const tenant of state.tenants) {
    if (!tenantIds.has(tenant.id)) continue;
    const { rows } = buildTenantLedger(tenant, state.ledger, state.invoices, state.rentChanges);
    for (const r of rows) if (r.invoiceId && r.invoiceStatus === "Paid") paid.add(r.invoiceId);
  }
  return paid;
}

/**
 * Every reminder, derived from the database each render — there is no second copy to drift. An
 * invoice reminder is hidden for good once dismissed (its row says so, so it is never re-created),
 * and reads as done when the landlord marked it done or the tenant has paid the invoice.
 */
export function buildReminderViews(
  state: Pick<AppState, "reminders" | "tenants" | "ledger" | "invoices" | "rentChanges">,
): ReminderView[] {
  const byInvoice = new Map(state.reminders.filter((r) => r.invoiceId).map((r) => [r.invoiceId!, r]));
  const paid = paidInvoiceIds(state);

  const manual: ReminderView[] = state.reminders
    .filter((r) => r.source === "manual")
    .map((r) => ({
      key: r.id,
      kind: "manual",
      id: r.id,
      title: r.title,
      propertyId: r.propertyId ?? undefined,
      tenantId: r.tenantId ?? undefined,
      dueDate: r.dueDate ?? undefined,
      completed: r.completed,
    }));

  const invoice: ReminderView[] = state.invoices
    .filter((inv) => !byInvoice.get(inv.id)?.dismissed)
    .map((inv) => {
      const isPaid = paid.has(inv.id);
      return {
        key: `inv-${inv.id}`,
        kind: "invoice",
        id: inv.id,
        title: inv.description || inv.chargeType,
        propertyId: state.tenants.find((t) => t.id === inv.tenantId)?.propertyId,
        tenantId: inv.tenantId,
        dueDate: inv.dueDate,
        completed: !!byInvoice.get(inv.id)?.completed || isPaid,
        paid: isPaid,
        amount: inv.amountDue,
        chargeType: inv.chargeType,
      };
    });

  return [...manual, ...invoice];
}

// ---- One-time import of reminders that used to live only in this browser's localStorage ----

const LEGACY_KEY = "landlordmangement.dashboard-reminders";

interface LegacyReminder {
  id: string;
  source?: "manual" | "invoice";
  title: string;
  propertyId?: string;
  tenantId?: string;
  dueDate?: string;
  completed: boolean;
  invoiceId?: string;
}

function readLegacy(): LegacyReminder[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as LegacyReminder[]) : [];
  } catch {
    return [];
  }
}

/**
 * Moves this browser's old localStorage reminders into the database once, after the first
 * successful load (so nothing races it): manual reminders become rows, and invoice reminders that
 * were marked done keep that state. Then the old key is removed, so it never runs again here.
 */
export function useImportLegacyReminders() {
  const { state, synced, addReminder, setInvoiceReminder } = useStore();
  const done = useRef(false);
  useEffect(() => {
    if (!synced || done.current || typeof window === "undefined") return;
    done.current = true;
    const legacy = readLegacy();
    if (legacy.length === 0) return;
    const invoiceIds = new Set(state.invoices.map((i) => i.id));
    const existingTitles = new Set(state.reminders.map((r) => `${r.title}|${r.dueDate ?? ""}`));
    for (const item of legacy) {
      if (item.source === "invoice" || item.invoiceId) {
        const invoiceId = item.invoiceId ?? item.id;
        if (item.completed && invoiceIds.has(invoiceId)) setInvoiceReminder(invoiceId, { completed: true });
      } else if (item.title?.trim() && !existingTitles.has(`${item.title}|${item.dueDate ?? ""}`)) {
        const row: Omit<Reminder, "id"> = {
          source: "manual",
          title: item.title.trim(),
          propertyId: item.propertyId ?? null,
          tenantId: item.tenantId ?? null,
          dueDate: item.dueDate ?? null,
          invoiceId: null,
          completed: !!item.completed,
          dismissed: false,
        };
        addReminder(row);
      }
    }
    try {
      window.localStorage.removeItem(LEGACY_KEY);
    } catch {
      /* storage blocked — the import is idempotent enough (title+date dedupe) to retry safely */
    }
  }, [synced, state.invoices, state.reminders, addReminder, setInvoiceReminder]);
}
