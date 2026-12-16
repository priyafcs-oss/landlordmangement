import jsPDF from "jspdf";
import { fmtCurrency, todayISO, type LedgerRow } from "@/lib/calculations";
import type { Tenant } from "@/lib/types";

export const LEDGER_SOURCE_LABELS: Record<string, string> = {
  manual: "Manual entry",
  bank_feed: "Bank feed",
  agent_statement: "Agent statement",
};

/**
 * jsPDF's built-in "helvetica" font only supports WinAnsi encoding. Intl.NumberFormat (used by
 * fmtCurrency) renders negative amounts with a Unicode minus sign (U+2212) rather than an ASCII
 * hyphen, which that font has no glyph for — it renders as garbled/garbage characters. Normalize
 * before every doc.text() call rather than changing fmtCurrency itself, which is correct
 * everywhere else it's used (real HTML, where the browser renders Unicode fine).
 */
export function pdfSafe(s: string): string {
  return s.replace(/−/g, "-").replace(/ /g, " ");
}

function sourceTag(r: LedgerRow): string {
  if (!r.source || r.source === "manual") return "";
  return ` [${LEDGER_SOURCE_LABELS[r.source] ?? r.source}]`;
}

export function ledgerFileName(tenant: Pick<Tenant, "name">, suffix = todayISO()): string {
  return `ledger-${tenant.name.replace(/\s+/g, "-").toLowerCase()}-${suffix}.pdf`;
}

/** The tenant statement PDF — shared by the Rental Hub's PDF/Email export, the snapshot filed when
 * a tenant is archived, and the archived-tenant ledger view on the property's Tenancy tab. */
export function buildLedgerPdf({
  tenant,
  propertyAddress,
  rows,
  total,
  paidUpTo,
}: {
  tenant: Tenant;
  propertyAddress: string;
  rows: LedgerRow[];
  total: number;
  paidUpTo: string;
}): jsPDF {
  const doc = new jsPDF();
  const marginX = 14;
  const rightEdge = 196;
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = 18;

  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text(pdfSafe(`Tenant Statement - ${tenant.name}`), marginX, y);
  y += 7;

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(85);
  doc.text(
    pdfSafe(
      `${propertyAddress} - Rent ${fmtCurrency(tenant.rentAmount)} / ${tenant.rentFrequency} - Paid up to ${paidUpTo} - Generated ${todayISO()}`,
    ),
    marginX,
    y,
  );
  y += 5;
  if (tenant.vacatingDate) {
    doc.text(
      pdfSafe(`Lease from ${tenant.leaseStart ?? "-"} - Moved out ${tenant.vacatingDate}`),
      marginX,
      y,
    );
    y += 5;
  }
  y += 3;

  const col = {
    date: marginX,
    desc: marginX + 24,
    debit: marginX + 112,
    credit: marginX + 142,
    balance: marginX + 172,
  };

  const drawHeader = () => {
    doc.setFontSize(9);
    doc.setTextColor(17);
    doc.setFont("helvetica", "bold");
    doc.text("Date", col.date, y);
    doc.text("Description", col.desc, y);
    doc.text("Debit", col.debit, y);
    doc.text("Credit", col.credit, y);
    doc.text("Balance", col.balance, y);
    y += 2;
    doc.setDrawColor(229);
    doc.line(marginX, y, rightEdge, y);
    y += 5;
    doc.setFont("helvetica", "normal");
  };

  drawHeader();
  let sumDebit = 0;
  let sumCredit = 0;
  rows.forEach((r) => {
    sumDebit += r.debit;
    sumCredit += r.credit;
    if (y > pageHeight - 20) {
      doc.addPage();
      y = 18;
      drawHeader();
    }
    doc.text(r.date, col.date, y);
    doc.text(pdfSafe((r.description + sourceTag(r)).slice(0, 48)), col.desc, y);
    doc.text(r.debit ? pdfSafe(fmtCurrency(r.debit)) : "", col.debit, y);
    doc.text(r.credit ? pdfSafe(fmtCurrency(r.credit)) : "", col.credit, y);
    doc.text(pdfSafe(fmtCurrency(r.balance)), col.balance, y);
    y += 6;
  });

  y += 2;
  doc.setDrawColor(229);
  doc.line(marginX, y, rightEdge, y);
  y += 6;
  doc.setFont("helvetica", "bold");
  doc.setTextColor(17);
  doc.text("Totals", col.desc, y);
  doc.text(pdfSafe(fmtCurrency(sumDebit)), col.debit, y);
  doc.text(pdfSafe(fmtCurrency(sumCredit)), col.credit, y);
  y += 7;
  doc.text("Closing balance", col.desc, y);
  doc.text(pdfSafe(fmtCurrency(total)), col.balance, y);

  return doc;
}
