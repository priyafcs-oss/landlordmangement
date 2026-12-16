import { describe, expect, it } from "vitest";
import { defaultBond, fourWeeksRent } from "@/lib/agreementDefaults";
import type { AiIntakeProposal, Tenant } from "@/lib/types";

const tenant = (over: Partial<Tenant> = {}) =>
  ({
    name: "Vinay Kumar",
    propertyId: "p1",
    rentAmount: 700,
    rentFrequency: "Weekly",
    ...over,
  }) as Tenant;

const lease = (
  name: string,
  bondAmount: number | undefined,
  created_at: string,
  propertyId = "p1",
) =>
  ({
    kind: "tenant_lease",
    propertyId,
    created_at,
    payload: { name, bondAmount, rentAmount: 700, rentFrequency: "Weekly", confidence: 0.9 },
  }) as unknown as AiIntakeProposal;

describe("fourWeeksRent", () => {
  it("converts any frequency to four weeks", () => {
    expect(fourWeeksRent(700, "Weekly")).toBe(2800);
    expect(fourWeeksRent(1400, "Fortnightly")).toBe(2800);
    expect(fourWeeksRent(3033.33, "Monthly")).toBe(2800); // 3033.33 × 12 / 52 × 4
    expect(fourWeeksRent(0, "Weekly")).toBe(0);
  });
});

describe("defaultBond", () => {
  it("uses the tenant's saved bond first", () => {
    expect(
      defaultBond(tenant({ bondAmount: 2600 }), [lease("Vinay Kumar", 2800, "2026-01-01")]),
    ).toEqual({ amount: 2600, source: "tenant" });
  });

  it("falls back to the latest matching uploaded lease at the same property", () => {
    const proposals = [
      lease("Vinay Kumar", 2400, "2025-01-01"),
      lease("V. Kumar", 2800, "2026-01-01"),
      lease("Someone Else", 9999, "2026-06-01"),
      lease("Vinay Kumar", 1111, "2026-07-01", "other-property"),
    ];
    expect(defaultBond(tenant(), proposals)).toEqual({ amount: 2800, source: "lease" });
  });

  it("suggests 4 weeks' rent when nothing is on file", () => {
    expect(defaultBond(tenant(), [])).toEqual({ amount: 2800, source: "suggested" });
  });

  it("returns null with no tenant and no rent", () => {
    expect(defaultBond(undefined, [])).toBeNull();
  });
});
