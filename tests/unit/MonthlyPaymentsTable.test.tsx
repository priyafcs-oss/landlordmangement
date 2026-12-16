import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Loan, Property, PropertyBill, Tenant, TenantInvoice } from "@/lib/types";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/lib/store", () => ({
  useStore: () => ({ state: { properties: [], providers: [], providerProperties: [], tenants: [], bills: [], expenses: [], assets: [], invoices: [] } }),
}));

const { MonthlyPaymentsTable } = await import("@/components/MonthlyPaymentsTable");

const facer = { id: "p1", address: "10 Facer Ct", assetId: "a1" } as Property;
const loan = { id: "l1", propertyId: "p1", bankName: "ANZ", accountNumber: "00001234", totalBalance: 1, interestRate: 6, monthlyEmi: 7341, repaymentFrequency: "Monthly", dueDayOfMonth: 8, isDirectDebit: false, linkedBankAccount: "Offset 9999" } as Loan;
const council = { id: "b1", propertyId: "p1", billType: "Council Rates", amount: 612, dueDate: "2026-12-20", status: "Unpaid" } as PropertyBill;

describe("MonthlyPaymentsTable", () => {
  it("shows one row per property with loan transfer details and this month's bills", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 16, 12));
    render(
      <MonthlyPaymentsTable
        properties={[facer]}
        bills={[council]}
        expenses={[]}
        ledger={[]}
        tenants={[]}
        loans={[loan]}
        loanStatements={[]}
        insurancePolicies={[]}
      />,
    );
    expect(screen.getByText("December 2026")).toBeTruthy();
    expect(screen.getByText("10 Facer Ct")).toBeTruthy();
    expect(screen.getByText(/Due 20 Dec · \$612/)).toBeTruthy();
    expect(screen.getByText("Manual transfer")).toBeTruthy();
    expect(screen.getByText("From: Offset 9999")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByText("January 2027")).toBeTruthy();
    expect(screen.getAllByText(/8 Jan · \$7,341/).length).toBeGreaterThan(0);
    vi.useRealTimers();
  });
});

describe("MonthlyPaymentsTable — water recharge and documents", () => {
  it("shows whether the tenant was invoiced for water usage, and opens the bill", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 16, 12));
    const tenant = { id: "t1", name: "Sam", propertyId: "p1", rentAmount: 0, rentFrequency: "Weekly", leaseStart: "2026-07-01" } as Tenant;
    const water = {
      id: "w1",
      propertyId: "p1",
      billType: "Water",
      amount: 300,
      dueDate: "2026-12-22",
      issueDate: "2026-12-01",
      status: "Unpaid",
      sourceFileName: "water.pdf",
      sourceFileData: "storage:water",
      lineItems: [{ description: "Water usage", amount: 120, rechargeToTenant: true, tenantId: "t1", recharged: true }],
    } as PropertyBill;
    const invoice: TenantInvoice = { id: "i1", tenantId: "t1", chargeType: "Water Usage", amountDue: 120, dateIssued: "2026-12-01", dueDate: "2026-12-15", description: "Water usage" };
    render(
      <MonthlyPaymentsTable
        properties={[facer]}
        bills={[water]}
        expenses={[]}
        ledger={[]}
        tenants={[tenant]}
        loans={[]}
        loanStatements={[]}
        insurancePolicies={[]}
        invoices={[invoice]}
      />,
    );
    expect(screen.getByText("Invoiced $120 · not paid")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open Water bill" })).toBeTruthy();
    vi.useRealTimers();
  });
});

it("still renders when a tenant has no lease start (paid status just unknown)", () => {
  const tenant = { id: "t1", name: "Sam", propertyId: "p1", rentAmount: 400, rentFrequency: "Weekly" } as Tenant;
  const water = {
    id: "w1", propertyId: "p1", billType: "Water", amount: 300, dueDate: "2026-12-22", issueDate: "2026-12-01", status: "Unpaid",
    lineItems: [{ description: "Water usage", amount: 120, rechargeToTenant: true, tenantId: "t1", recharged: true }],
  } as PropertyBill;
  const invoice: TenantInvoice = { id: "i1", tenantId: "t1", chargeType: "Water Usage", amountDue: 120, dateIssued: "2026-12-01", dueDate: "2026-12-15", description: "Water usage" };
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 16, 12));
  render(
    <MonthlyPaymentsTable properties={[facer]} bills={[water]} expenses={[]} ledger={[]} tenants={[tenant]} loans={[]} loanStatements={[]} insurancePolicies={[]} invoices={[invoice]} />,
  );
  expect(screen.getByText("Invoiced $120")).toBeTruthy();
  vi.useRealTimers();
});
