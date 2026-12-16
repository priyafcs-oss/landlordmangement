import type { AiIntakeProposal, AppState } from "@/lib/types";

/** Expense categories that represent hands-on property-upkeep work — the Maintenance tab's
 * "Warranties & receipts" panel surfaces an invoice/receipt for any of these, not just literal
 * "Repairs & Maintenance" (a pest control or gardening invoice is the same kind of record). */
const MAINTENANCE_ADJACENT_CATEGORIES = new Set(["Repairs & Maintenance", "Pest Control", "Gardening / Lawn Mowing", "Cleaning"]);

export interface DocumentEntry {
  id: string;
  kind:
    | "Maintenance"
    | "Condition Report"
    | "Lease Agreement"
    | "Tenant Document"
    | "Rent Statement"
    | "Property Document"
    | "Depreciation Report"
    | "Unrecognised"
    | "Loan Document"
    | "Loan Statement"
    | "Bank Statement"
    | "Property Sale"
    | "Management Agreement"
    | "Insurance Document"
    | "Compliance Certificate"
    | "Manual Document";
  /** The date this document is anchored to for period filtering/grouping/sorting — the period it
   * covers when there is one (a statement's periodStart, a lease's start date), not necessarily
   * when it was added. */
  date: string;
  /** When the underlying record was actually created — shown as "Date added", separate from
   * `date` above. Undefined for sources with no created_at wired through yet. */
  dateAdded?: string;
  /** Pre-formatted "start → end" (or a single date) for the period this document covers, when
   * there is one — e.g. a rent statement's billing period, a lease's term. Undefined when a
   * document has no real period (an ID scan, a condition report). */
  period?: string;
  propertyId?: string;
  tenantId?: string;
  label: string;
  amount?: number;
  status?: string;
  fileName?: string;
  fileData?: string;
  /** The statement this document's own line was extracted from/posted alongside, when it's a
   * different file from the document itself — e.g. a maintenance invoice deducted on an agent
   * statement carries both its own invoice PDF and a link to that statement. Undefined for a kind
   * with no such distinction, or when there's nothing beyond the primary document to show. */
  statementFileName?: string;
  statementFileData?: string;
  subject?: string;
  emailBody?: string;
  /** Warranty expiry date (ISO), when this "Maintenance" document is a warranted item — drives the
   * expiring/expired badge that used to be specific to the Maintenance tab's own list. Undefined
   * for every other kind, and for maintenance items with no warranty on file. */
  warrantyExpiry?: string;
}

/** Same label/fileName/subject match `DocumentsContent`'s search box uses — shared so the search
 * inside embedded `DocumentsSection` instances behaves identically instead of drifting. */
export function matchesDocumentQuery(d: Pick<DocumentEntry, "label" | "fileName" | "subject">, query: string): boolean {
  if (!query) return true;
  return `${d.label} ${d.fileName ?? ""} ${d.subject ?? ""}`.toLowerCase().includes(query.toLowerCase());
}

/** Best-effort period range read off an AI-extracted proposal's payload — the payload union
 * doesn't share a common shape, so this checks for the fields by name rather than per-kind. */
function payloadPeriod(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const p = payload as Record<string, unknown>;
  if (typeof p.periodStart === "string" && typeof p.periodEnd === "string") return `${p.periodStart} → ${p.periodEnd}`;
  if (typeof p.effectiveFrom === "string") return `From ${p.effectiveFrom}`;
  return undefined;
}

/** The date this proposal's document actually belongs to (its period/document date), falling
 * back to when it was uploaded — used for FY filtering/grouping instead of upload date alone. */
function payloadAnchorDate(payload: unknown, documentDate: string | undefined, createdAt: string | undefined): string {
  if (payload && typeof payload === "object") {
    const p = payload as Record<string, unknown>;
    if (typeof p.periodStart === "string") return p.periodStart;
  }
  return documentDate || createdAt?.slice(0, 10) || "";
}

function proposalDocumentKind(kind: AiIntakeProposal["kind"]): DocumentEntry["kind"] {
  switch (kind) {
    case "tenant_lease":
      return "Lease Agreement";
    case "property_detail":
      return "Property Document";
    case "depreciation_report":
      return "Depreciation Report";
    case "unclassified":
      return "Unrecognised";
    case "loan_document":
      return "Loan Document";
    case "loan_statement":
      return "Loan Statement";
    case "bank_statement":
      return "Bank Statement";
    case "property_sale":
      return "Property Sale";
    case "agency_agreement":
      return "Management Agreement";
    default:
      return "Rent Statement";
  }
}

function proposalDocumentLabel(p: AiIntakeProposal): string {
  switch (p.kind) {
    case "bill":
      return p.providerName || "Bill";
    case "expense":
      return (p.payload as { itemName?: string }).itemName ?? "Transaction";
    case "tenant_lease":
      return (p.payload as { name?: string }).name ?? "Lease agreement";
    case "property_detail":
      return (p.payload as { documentCategory?: string }).documentCategory ?? "Property document";
    case "depreciation_report":
      return (p.payload as { quantitySurveyor?: string }).quantitySurveyor ?? "Depreciation report";
    case "unclassified":
      return (p.payload as { documentCategory?: string }).documentCategory ?? "Unrecognised document";
    case "loan_document":
    case "loan_statement":
      return (p.payload as { lenderName?: string }).lenderName ?? "Loan";
    case "bank_statement":
      return (p.payload as { bankName?: string }).bankName ?? "Bank statement";
    case "property_sale":
      return "Property sale";
    case "agency_agreement":
      return (p.payload as { agencyName?: string }).agencyName ?? "Management agreement";
    default:
      return (p.payload as { tenantName?: string }).tenantName ?? "Rent statement";
  }
}

/** Every reusable reference document across the portfolio, aggregated from every source that
 * carries one (tenants, lease history, expenses, inspections, AI intake proposals, providers) —
 * the single source every document surface (the standalone /documents page, and each property
 * tab's own "Documents" section) reads from. */
export function buildDocumentEntries(state: AppState): DocumentEntry[] {
  return [
    // A tenant's signed lease, ID proof and bond transfer form are entered directly on the
    // Tenant record (TenantDialog) rather than through the AI intake pipeline, so unlike every
    // other kind below these never showed up here at all until now.
    ...state.tenants.flatMap((t): DocumentEntry[] => {
      const out: DocumentEntry[] = [];
      if (t.leaseDocumentFileData) {
        out.push({
          id: `${t.id}-lease`,
          kind: "Lease Agreement",
          date: t.leaseStart ?? "",
          dateAdded: t.created_at,
          period: t.leaseStart ? `${t.leaseStart} → ${t.leaseExpiry || "Periodic"}` : undefined,
          propertyId: t.propertyId,
          tenantId: t.id,
          label: `${t.name} — lease agreement`,
          fileName: t.leaseDocumentFileName,
          fileData: t.leaseDocumentFileData,
        });
      }
      if (t.idProofFileData) {
        out.push({
          id: `${t.id}-id`,
          kind: "Tenant Document",
          date: t.leaseStart ?? "",
          dateAdded: t.created_at,
          propertyId: t.propertyId,
          tenantId: t.id,
          label: `${t.name} — ID proof`,
          fileName: t.idProofFileName,
          fileData: t.idProofFileData,
        });
      }
      if (t.bondTransferFileData) {
        out.push({
          id: `${t.id}-bond`,
          kind: "Tenant Document",
          date: t.bondLodgementDate ?? t.leaseStart ?? "",
          dateAdded: t.created_at,
          propertyId: t.propertyId,
          tenantId: t.id,
          label: `${t.name} — bond transfer form`,
          fileName: t.bondTransferFileName,
          fileData: t.bondTransferFileData,
        });
      }
      if (t.finalStatementFileData) {
        out.push({
          id: `${t.id}-final-ledger`,
          kind: "Tenant Document",
          date: t.archivedAt ?? t.vacatingDate ?? t.leaseStart ?? "",
          dateAdded: t.archivedAt ?? undefined,
          period: t.leaseStart ? `${t.leaseStart} → ${t.vacatingDate || t.leaseExpiry || "—"}` : undefined,
          propertyId: t.propertyId,
          tenantId: t.id,
          label: `${t.name} — final rental ledger${t.archivedAt ? ` (archived ${t.archivedAt})` : ""}`,
          fileName: t.finalStatementFileName ?? undefined,
          fileData: t.finalStatementFileData,
        });
      }
      for (const d of t.tenantDocuments ?? []) {
        out.push({
          id: `${t.id}-doc-${d.id}`,
          kind: "Tenant Document",
          date: d.uploadedAt,
          dateAdded: d.uploadedAt,
          propertyId: t.propertyId,
          tenantId: t.id,
          label: `${t.name} — ${d.category}`,
          fileName: d.name,
          fileData: d.data,
        });
      }
      return out;
    }),
    // Past leases archived at renewal time keep their own signed document.
    ...state.leaseHistory
      .filter((h) => h.leaseDocumentFileData)
      .map((h) => {
        const tenant = state.tenants.find((t) => t.id === h.tenantId);
        return {
          id: `${h.id}-lease`,
          kind: "Lease Agreement" as const,
          date: h.pastStartDate,
          dateAdded: h.created_at,
          period: `${h.pastStartDate} → ${h.pastEndDate}`,
          propertyId: tenant?.propertyId,
          tenantId: h.tenantId,
          label: `${tenant?.name ?? "Former tenant"} — lease (${h.pastStartDate} to ${h.pastEndDate})`,
          fileName: h.leaseDocumentFileName,
          fileData: h.leaseDocumentFileData,
        };
      }),
    // Only expenses that are themselves reusable reference material — a maintenance-type job's
    // invoice, or anything carrying a warranty — not every routine one-off transaction. Falls
    // back to sourceFileData (the statement a line was extracted from, e.g. an agent-statement
    // tradesperson deduction) when there's no separate invoice file — since the Source/Invoice
    // split, a statement-derived expense in one of these categories often has only that. Not just
    // "Repairs & Maintenance" — pest control, gardening and cleaning invoices are the same kind of
    // hands-on property-upkeep record a landlord wants on file here too.
    ...state.expenses
      .filter(
        (e) =>
          (e.invoiceFileData || e.sourceFileData || e.sourceEmailBody) &&
          (MAINTENANCE_ADJACENT_CATEGORIES.has(e.category ?? "") || e.hasWarranty || e.warrantyExpiry),
      )
      .map((e) => ({
        id: e.id,
        kind: "Maintenance" as const,
        date: e.date,
        dateAdded: e.created_at,
        period: e.periodStart && e.periodEnd ? `${e.periodStart} → ${e.periodEnd}` : undefined,
        propertyId: e.propertyId,
        tenantId: e.tenantId,
        label: e.itemName,
        amount: e.cost,
        status: e.status,
        fileName: e.invoiceFileName ?? e.sourceFileName ?? undefined,
        fileData: e.invoiceFileData ?? e.sourceFileData ?? undefined,
        // Only distinct from the primary document when there's a real invoice AND a separate
        // statement it was posted alongside — when there's no invoice, the primary document above
        // already IS the statement, so showing it again here would just be the same file twice.
        statementFileName: e.invoiceFileData ? (e.sourceFileName ?? undefined) : undefined,
        statementFileData: e.invoiceFileData ? (e.sourceFileData ?? undefined) : undefined,
        subject: e.sourceSubject,
        emailBody: e.sourceEmailBody,
        warrantyExpiry: e.hasWarranty ? e.warrantyExpiry : undefined,
      })),
    // Inspection reports/condition reports — currently the only place these get attached.
    ...state.inspections
      .filter((i) => i.fileData)
      .map((i) => ({
        id: i.id,
        kind: "Condition Report" as const,
        date: i.date,
        dateAdded: i.created_at,
        propertyId: i.propertyId,
        tenantId: i.tenantId,
        label: `${i.type} inspection`,
        fileName: i.fileFileName,
        fileData: i.fileData,
      })),
    // A dismissed proposal was explicitly rejected as not worth keeping (the wrong property, a
    // duplicate, junk) — it shouldn't linger in every document list as if it were a filed record.
    ...state.aiProposals
      .filter((p) => p.kind !== "bill" && p.kind !== "expense" && p.status !== "dismissed")
      .map((p) => {
        const kind = proposalDocumentKind(p.kind);
        const label = proposalDocumentLabel(p);
        return {
          id: p.id,
          kind,
          date: payloadAnchorDate(p.payload, p.documentDate, p.created_at),
          dateAdded: p.created_at,
          period: payloadPeriod(p.payload),
          propertyId: p.propertyId,
          tenantId: p.matchedTenantId,
          label,
          status: p.status,
          fileName: p.sourceFileName,
          fileData: p.sourceFileData,
          subject: p.sourceSubject,
          emailBody: p.sourceEmailBody,
        };
      }),
    // Insurance policy certificates/schedules — one entry per policy that actually carries a file.
    ...state.insurancePolicies
      .filter((i) => i.fileData)
      .map((i) => ({
        id: `${i.id}-insurance`,
        kind: "Insurance Document" as const,
        date: i.coverStart ?? i.created_at?.slice(0, 10) ?? "",
        dateAdded: i.created_at,
        period: i.coverStart ? `${i.coverStart} → ${i.coverEnd || "ongoing"}` : undefined,
        propertyId: i.propertyId,
        label: `${i.insurer} — ${i.coverTypes.join(", ") || "insurance policy"}`,
        fileName: i.fileName,
        fileData: i.fileData,
      })),
    // Compliance certificates (smoke alarms, pool safety, electrical safety switches, etc.) —
    // one entry per certificate that carries a file.
    ...state.complianceCertificates
      .filter((c) => c.fileData)
      .map((c) => ({
        id: `${c.id}-compliance`,
        kind: "Compliance Certificate" as const,
        date: c.issueDate ?? c.created_at?.slice(0, 10) ?? "",
        dateAdded: c.created_at,
        period: c.issueDate ? `${c.issueDate} → ${c.expiryDate || "no expiry"}` : undefined,
        propertyId: c.propertyId,
        label: `${c.certType} certificate`,
        fileName: c.fileName,
        fileData: c.fileData,
      })),
    // Manually-stored documents the AI reader couldn't process (see UploadDocumentDialog's
    // "Store without AI processing" fallback) — one entry per attachment, since a note can carry
    // more than one file.
    ...state.propertyNotes.flatMap((n) =>
      n.attachments.map((a, i) => ({
        id: `${n.id}-attachment-${i}`,
        kind: "Manual Document" as const,
        date: n.created_at?.slice(0, 10) ?? "",
        dateAdded: n.created_at,
        propertyId: n.propertyId,
        label: `${n.category ?? "Document"} — ${n.title}`,
        fileName: a.name,
        fileData: a.data,
      })),
    ),
    // The offer/contract/approval letter attached when a loan was first added (AddLoanDialog) —
    // distinct from the AI-reviewed "Loan Document"/"Loan Statement" proposals below, which only
    // ever cover documents forwarded through the upload-and-review pipeline, not this one.
    ...state.loans
      .filter((l) => l.sourceFileData)
      .map((l) => ({
        id: `${l.id}-loan-doc`,
        kind: "Loan Document" as const,
        date: l.startDate ?? l.created_at?.slice(0, 10) ?? "",
        dateAdded: l.created_at,
        propertyId: l.propertyId,
        label: `${l.bankName} — loan document`,
        fileName: l.sourceFileName,
        fileData: l.sourceFileData,
      })),
    // The signed Property Management Agreement on a (provider, property) agreement — has nowhere
    // else to live as a document, and its fee terms are directly tied to a period (start → next
    // review). One entry per provider_agreements row now (a provider can hold a different signed
    // agreement, and file, at each property it manages), not one per provider.
    ...state.providerAgreements
      .filter((a) => a.contractFileData)
      .map((a) => {
        const provider = state.providers.find((p) => p.id === a.providerId);
        return {
          id: `${a.id}-agreement`,
          kind: "Management Agreement" as const,
          date: a.contractStartDate ?? a.created_at?.slice(0, 10) ?? "",
          dateAdded: a.created_at,
          period: a.contractStartDate ? `${a.contractStartDate} → ${a.contractReviewDate || "ongoing"}` : undefined,
          propertyId: a.propertyId,
          label: `${provider?.name ?? "Managing agent"} — management agreement`,
          fileName: a.contractFileName,
          fileData: a.contractFileData,
        };
      }),
  ].sort((a, b) => (a.date < b.date ? 1 : -1));
}
