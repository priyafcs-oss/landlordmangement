import { buildTenantLedger, paidUpToDetails } from "@/lib/calculations";
import { propertyLabel } from "@/lib/format";
import type { AppState } from "@/lib/types";

/**
 * Everything the AI Assistant can see: the whole portfolio, every table, so it can answer
 * questions like "why doesn't this agent statement match?" from the actual records rather than a
 * five-field summary. Kept to what's useful as text:
 * - document contents are never sent (file markers, base64, photos/videos) — only their file NAMES;
 * - settings/config/template tables are left out;
 * - long free text is clipped;
 * - each tenant gets their live balance and paid-up date, each invoice its paid status, so the
 *   assistant reads the same figures the app shows instead of re-deriving them.
 * If the result is still very large, the oldest ledger/expense/bill rows are dropped first.
 */

const SKIP_TABLES = new Set<string>([
  "aiConfig",
  "leaseTemplate",
  "tenantInfoStatement",
  "reportHistory",
  "goldDetails",
  "etfDetails",
  "valuationSnapshots",
  "loanBalanceSnapshots",
]);

/** File payloads and other noise — never useful to the model and potentially megabytes. */
const DROP_KEY = /(FileData|fileData|^data$|photos|videos|base64|owner_id|passwordNote|portalUsername|sourceFileUrl|thumbnail)/;
const MAX_TEXT = 1500;
/** ~2M characters is far inside the model's window but keeps requests quick. */
const MAX_CHARS = 2_000_000;

function clean(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "string") {
    if (/^(storage:|gdrive:|data:)/.test(value)) return undefined;
    return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value;
  }
  if (typeof value !== "object") return value;
  if (depth > 6) return undefined;
  if (Array.isArray(value)) {
    const out = value.map((v) => clean(v, depth + 1)).filter((v) => v !== undefined);
    return out.length ? out : undefined;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (DROP_KEY.test(k)) continue;
    const c = clean(v, depth + 1);
    if (c !== undefined) out[k] = c;
  }
  return Object.keys(out).length ? out : undefined;
}

export function buildAiPortfolioData(state: AppState): Record<string, unknown> {
  const tables: Record<string, unknown> = {};
  for (const [name, rows] of Object.entries(state)) {
    if (SKIP_TABLES.has(name)) continue;
    const c = clean(rows);
    if (c !== undefined) tables[name] = c;
  }

  // Derived figures the app itself shows — so "is X in arrears / did they pay invoice Y" is read,
  // not recomputed by the model.
  const invoiceStatus: Record<string, string> = {};
  const tenantBalances = state.tenants.map((t) => {
    try {
      const l = buildTenantLedger(t, state.ledger, state.invoices, state.rentChanges);
      for (const r of l.rows) if (r.invoiceId && r.invoiceStatus) invoiceStatus[r.invoiceId] = r.invoiceStatus;
      const paidUpTo = paidUpToDetails(t, state.ledger, state.rentChanges, state.invoices).date;
      return {
        tenantId: t.id,
        name: t.name,
        property: propertyLabel(state.properties.find((p) => p.id === t.propertyId)),
        owingToday: l.overdue,
        rentArrears: l.outstandingRent,
        invoicesOutstanding: l.outstandingInvoices,
        nextRentDue: l.nextDue,
        paidUpTo,
      };
    } catch {
      return { tenantId: t.id, name: t.name, note: "balance unavailable (no lease start on file?)" };
    }
  });
  const propertyNames = Object.fromEntries(state.properties.map((p) => [p.id, propertyLabel(p)]));

  const data: Record<string, unknown> = {
    today: new Date().toISOString().slice(0, 10),
    propertyNames,
    tenantBalances,
    invoiceStatus,
    tables,
  };

  // Size guard: drop the oldest rows of the big history tables until it fits.
  let json = JSON.stringify(data);
  if (json.length > MAX_CHARS) {
    for (const years of [5, 3, 2, 1]) {
      const cutoff = `${new Date().getFullYear() - years}-07-01`;
      for (const name of ["ledger", "expenses", "bills", "emailInboxLog", "aiProposals"]) {
        const rows = tables[name];
        if (Array.isArray(rows)) {
          tables[name] = rows.filter((r) => {
            const d = (r as Record<string, unknown>).date ?? (r as Record<string, unknown>).dueDate ?? (r as Record<string, unknown>).created_at;
            return typeof d !== "string" || d >= cutoff;
          });
        }
      }
      data.note = `Rows dated before ${cutoff} were left out to keep this request small.`;
      json = JSON.stringify(data);
      if (json.length <= MAX_CHARS) break;
    }
  }
  return data;
}
