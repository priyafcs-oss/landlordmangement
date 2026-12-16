import { describe, expect, it } from "vitest";
import { currentTenants } from "@/lib/tenancy";
import { matchTenantByText } from "@/lib/feedSuggest";
import { buildDocumentEntries } from "@/lib/documents";
import { buildLedgerPdf } from "@/lib/ledgerPdf";
import type { AppState, Tenant } from "@/lib/types";

const tenant = (over: Partial<Tenant>) =>
  ({
    id: "t1",
    name: "Vinay Kumar",
    propertyId: "p1",
    leaseStart: "2026-01-03",
    paidUpToDate: "2026-01-02",
    rentAmount: 700,
    rentFrequency: "Weekly",
    ...over,
  }) as Tenant;

describe("archived tenants", () => {
  it("are never a current tenant", () => {
    expect(currentTenants([tenant({ archivedAt: "2026-12-16" })], "p1", "2026-12-16")).toEqual([]);
    expect(currentTenants([tenant({})], "p1", "2026-12-16")).toHaveLength(1);
  });

  it("lose to an active tenant of the same surname in bank-feed matching", () => {
    const archived = tenant({ id: "old", name: "Ravi Kumar", archivedAt: "2026-12-01" });
    const active = tenant({ id: "new", name: "Asha Kumar" });
    expect(
      matchTenantByText([archived, active], "TRANSFER FROM KUMAR RENT", "2026-12-10")?.tenant.id,
    ).toBe("new");
  });

  it("file their final rental ledger as a Tenant Document", () => {
    const t = tenant({
      archivedAt: "2026-12-16",
      vacatingDate: "2026-11-22",
      finalStatementFileName: "ledger-vinay-kumar-final-2026-12-16.pdf",
      finalStatementFileData: "data:application/pdf;base64,AAAA",
    });
    // Every collection the document builder reads defaults to empty; only tenants matter here.
    const state = new Proxy({ tenants: [t] } as Record<string, unknown>, {
      get: (obj, key: string) => (key in obj ? obj[key] : []),
    }) as unknown as AppState;
    const entry = buildDocumentEntries(state).find((e) => e.id === "t1-final-ledger");
    expect(entry).toMatchObject({
      kind: "Tenant Document",
      propertyId: "p1",
      tenantId: "t1",
      label: "Vinay Kumar — final rental ledger (archived 2026-12-16)",
      period: "2026-01-03 → 2026-11-22",
    });
  });

  it("builds a ledger PDF", () => {
    const pdf = buildLedgerPdf({
      tenant: tenant({ vacatingDate: "2026-11-22" }),
      propertyAddress: "1 Test St",
      rows: [
        {
          id: "r1",
          date: "2026-01-03",
          description: "Rent Due",
          debit: 700,
          credit: 0,
          balance: 700,
          isDue: true,
        },
      ],
      total: 700,
      paidUpTo: "2026-01-02",
    });
    expect(pdf.output("datauristring")).toMatch(/^data:application\/pdf/);
  });
});
