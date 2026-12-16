import { describe, expect, it } from "vitest";
import { computeInsuranceAlerts, computeLoanAlerts } from "@/lib/overview";
import type { InsurancePolicy, Loan, Property } from "@/lib/types";

const prop = (id: string, address: string) => ({ id, address }) as Property;
const loan = (over: Partial<Loan>) =>
  ({ id: "l1", propertyId: "p1", bankName: "CBA", totalBalance: 500000, monthlyEmi: 0, ...over }) as Loan;

describe("computeInsuranceAlerts", () => {
  it("no longer warns when a property has no insurance on file", () => {
    expect(computeInsuranceAlerts([prop("p1", "1 Cornelia St")], [])).toEqual([]);
  });

  it("still warns when a policy is due for renewal soon", () => {
    const soon = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
    const policy = { id: "ip1", propertyId: "p1", insurer: "NRMA", coverEnd: soon } as InsurancePolicy;
    expect(computeInsuranceAlerts([prop("p1", "1 Cornelia St")], [policy])[0].label).toMatch(/NRMA policy renews in/);
  });
});

describe("computeLoanAlerts", () => {
  it("flags an open loan with no repayment amount", () => {
    expect(computeLoanAlerts([loan({})], [prop("p1", "1 Cornelia St")])).toEqual([
      { id: "noemi_l1", label: "No repayment (EMI) amount on file for the CBA loan" },
    ]);
  });

  it("names the property when several are in view", () => {
    const alerts = computeLoanAlerts([loan({})], [prop("p1", "1 Cornelia St"), prop("p2", "2 Facer Ct")]);
    expect(alerts[0].label).toContain("1 Cornelia St");
  });

  it("ignores loans with a repayment amount, paid-off loans and other properties' loans", () => {
    const props = [prop("p1", "1 Cornelia St")];
    expect(computeLoanAlerts([loan({ monthlyEmi: 2500 })], props)).toEqual([]);
    expect(computeLoanAlerts([loan({ status: "Paid Off" })], props)).toEqual([]);
    expect(computeLoanAlerts([loan({ propertyId: "p9" })], props)).toEqual([]);
  });
});
