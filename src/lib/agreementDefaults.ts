import { round2 } from "@/lib/calculations";
import { namesLooselyMatch } from "@/lib/providerMatch";
import { rentPerPeriod } from "@/lib/tenancy";
import type {
  AiIntakeProposal,
  RentFrequency,
  Tenant,
  TenantLeaseProposalPayload,
} from "@/lib/types";

export type BondSource = "tenant" | "lease" | "suggested";

/** Four weeks' rent — the usual NSW maximum bond, used only as a suggestion. */
export function fourWeeksRent(rentAmount: number, frequency: RentFrequency): number {
  return rentAmount > 0 ? round2(rentPerPeriod(rentAmount, frequency, "Weekly") * 4) : 0;
}

/**
 * The bond to prefill on a tenancy agreement, best source first: the tenant record; else the most
 * recent AI-read lease uploaded for this tenant at this property (matched by name, since lease
 * proposals aren't linked to a tenant id); else a 4-weeks'-rent suggestion. null when there's
 * nothing to go on (no tenant and no rent yet).
 */
export function defaultBond(
  tenant:
    Pick<Tenant, "name" | "propertyId" | "bondAmount" | "rentAmount" | "rentFrequency"> | undefined,
  proposals: Pick<AiIntakeProposal, "kind" | "propertyId" | "payload" | "created_at">[],
  fallbackRent?: { amount: number; frequency: RentFrequency },
): { amount: number; source: BondSource } | null {
  if (tenant?.bondAmount) return { amount: tenant.bondAmount, source: "tenant" };

  if (tenant?.name) {
    const fromLease = proposals
      .filter((p) => p.kind === "tenant_lease" && p.propertyId === tenant.propertyId)
      .map((p) => ({ p, payload: p.payload as TenantLeaseProposalPayload }))
      .filter(
        ({ payload }) =>
          !!payload?.bondAmount && !!payload.name && namesLooselyMatch(payload.name, tenant.name),
      )
      .sort((a, b) => (b.p.created_at ?? "").localeCompare(a.p.created_at ?? ""))[0];
    if (fromLease) return { amount: fromLease.payload.bondAmount!, source: "lease" };
  }

  const rent =
    fallbackRent ??
    (tenant ? { amount: tenant.rentAmount, frequency: tenant.rentFrequency } : undefined);
  const suggested = rent ? fourWeeksRent(rent.amount, rent.frequency) : 0;
  return suggested > 0 ? { amount: suggested, source: "suggested" } : null;
}
