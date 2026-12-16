import { describe, expect, it } from "vitest";
import { defaultRenewalStart, leaseEndDate } from "@/lib/calculations";

describe("defaultRenewalStart", () => {
  it("starts the new term the day after a fixed term ends", () => {
    expect(
      defaultRenewalStart({ leaseExpiry: "2027-01-31", leaseDuration: "12 Months" }, "2026-12-16"),
    ).toBe("2027-02-01");
  });

  it("rolls over month and year ends correctly", () => {
    expect(
      defaultRenewalStart({ leaseExpiry: "2026-12-31", leaseDuration: "6 Months" }, "2026-12-16"),
    ).toBe("2027-01-01");
  });

  it("uses today for a periodic lease or one with no end date", () => {
    expect(defaultRenewalStart({ leaseDuration: "Periodic" }, "2026-12-16")).toBe("2026-12-16");
    expect(
      defaultRenewalStart({ leaseExpiry: "2026-03-31", leaseDuration: "Periodic" }, "2026-12-16"),
    ).toBe("2026-12-16");
    expect(defaultRenewalStart({}, "2026-12-16")).toBe("2026-12-16");
  });

  it("a 12-month renewal from the default start ends a year later, the day before", () => {
    const start = defaultRenewalStart(
      { leaseExpiry: "2027-01-31", leaseDuration: "12 Months" },
      "2026-12-16",
    );
    expect(leaseEndDate(start, "12 Months")).toBe("2028-01-31");
  });
});
