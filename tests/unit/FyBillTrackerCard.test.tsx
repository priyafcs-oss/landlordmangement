import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Property, PropertyBill } from "@/lib/types";

const updateProperty = vi.fn();
vi.mock("@/lib/store", () => ({
  useStore: () => ({
    state: { properties: [], providers: [], providerProperties: [], tenants: [], bills: [], expenses: [], assets: [], invoices: [] },
    updateProperty,
  }),
}));

const { FyBillTracker } = await import("@/components/FyBillTracker");

const property = { id: "p1", address: "10 Facer Ct" } as Property;
const councilQ1 = {
  id: "b1",
  propertyId: "p1",
  billType: "Council Rates",
  amount: 612,
  dueDate: "2026-08-31",
  status: "Paid",
  paidDate: "2026-08-28",
} as PropertyBill;

describe("FyBillTracker card", () => {
  it("lists the suggested bills with paid and missing slots, and saves the schedule", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 16, 12));
    render(
      <FyBillTracker
        property={property}
        bills={[councilQ1]}
        expenses={[]}
        ledger={[]}
        tenants={[]}
        insurancePolicies={[]}
      />,
    );
    expect(screen.getByText("Council rates")).toBeTruthy();
    expect(screen.getByText(/Paid \$612 · 28 Aug/)).toBeTruthy();
    // Water Q1 (Jul–Sep) ended with nothing on file.
    expect(screen.getAllByText("Bill missing").length).toBeGreaterThan(0);
    // No tenants → rent isn't expected.
    expect(screen.getByText("Rent income")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Set up/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateProperty).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        billSchedule: expect.arrayContaining([
          expect.objectContaining({ type: "Council Rates", status: "expected", frequency: "Quarterly" }),
          expect.objectContaining({ type: "Rent", status: "not_applicable" }),
        ]),
      }),
    );
    vi.useRealTimers();
  });
});
