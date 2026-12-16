import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Loan, Property } from "@/lib/types";

const updateLoan = vi.fn();
vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
vi.mock("@/lib/store", () => ({
  useStore: () => ({
    state: { properties: [], providers: [], providerProperties: [], tenants: [], bills: [], expenses: [], assets: [], invoices: [], loans: [], loanStatements: [], entities: [] },
    updateLoan,
  }),
}));

const { MonthlyPaymentsTable } = await import("@/components/MonthlyPaymentsTable");

const facer = { id: "p1", address: "10 Facer Ct", assetId: "a1" } as Property;
const loan = { id: "l1", propertyId: "p1", bankName: "ANZ", accountNumber: "00003105", totalBalance: 1, interestRate: 6, monthlyEmi: 5229.54, repaymentFrequency: "Monthly", dueDayOfMonth: 8, nextRepaymentDate: "2026-09-08", isDirectDebit: false, linkedBankAccount: "Need to Manually be transferred" } as Loan;

describe("editing a loan from the Dashboard's monthly payments table", () => {
  it("saves the repayment amount, date, direct debit and account", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 17, 12));
    render(
      <MonthlyPaymentsTable properties={[facer]} bills={[]} expenses={[]} ledger={[]} tenants={[]} loans={[loan]} loanStatements={[]} insurancePolicies={[]} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit ANZ repayment" }));
    fireEvent.change(screen.getByLabelText("Monthly repayment ($)"), { target: { value: "5300" } });
    fireEvent.change(screen.getByLabelText("Next repayment date"), { target: { value: "2027-01-08" } });
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.change(screen.getByLabelText("Paid from account"), { target: { value: "Offset 6524" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateLoan).toHaveBeenCalledWith("l1", {
      monthlyEmi: 5300,
      repaymentFrequency: "Monthly",
      dueDayOfMonth: 8,
      nextRepaymentDate: "2027-01-08",
      isDirectDebit: true,
      linkedBankAccount: "Offset 6524",
    });
    vi.useRealTimers();
  });
});
