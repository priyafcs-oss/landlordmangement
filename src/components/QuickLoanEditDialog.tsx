import { useState } from "react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AddLoanDialog } from "@/components/AddLoanDialog";
import type { Loan } from "@/lib/types";

/** The handful of loan fields the monthly payments table runs on — repayment amount, schedule,
 * direct debit and paying account — editable straight from the Dashboard. Everything else lives in
 * the full loan form ("More loan details"). */
export function QuickLoanEditDialog({
  loan,
  propertyLabel,
  open,
  onOpenChange,
}: {
  loan: Loan;
  propertyLabel?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { updateLoan } = useStore();
  const [emi, setEmi] = useState(String(loan.monthlyEmi || ""));
  const [frequency, setFrequency] = useState<NonNullable<Loan["repaymentFrequency"]>>(loan.repaymentFrequency ?? "Monthly");
  const [dueDay, setDueDay] = useState(loan.dueDayOfMonth ? String(loan.dueDayOfMonth) : "");
  const [nextDate, setNextDate] = useState(loan.nextRepaymentDate ?? "");
  const [directDebit, setDirectDebit] = useState(!!loan.isDirectDebit);
  const [account, setAccount] = useState(loan.linkedBankAccount ?? "");

  const save = () => {
    const amount = Number(emi);
    if (!(amount > 0)) return toast.error("Enter the repayment amount");
    const day = dueDay === "" ? undefined : Number(dueDay);
    if (day !== undefined && !(Number.isInteger(day) && day >= 1 && day <= 31)) return toast.error("Repayment day must be 1–31");
    updateLoan(loan.id, {
      monthlyEmi: amount,
      repaymentFrequency: frequency,
      dueDayOfMonth: day,
      nextRepaymentDate: nextDate || undefined,
      isDirectDebit: directDebit,
      linkedBankAccount: account.trim() || undefined,
    });
    toast.success("Loan repayment updated");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {loan.bankName}
            {loan.accountNumber ? ` ····${loan.accountNumber.slice(-4)}` : ""}
          </DialogTitle>
          <DialogDescription>{propertyLabel ? `${propertyLabel} · ` : ""}Repayment details</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="ql-emi">Monthly repayment ($)</Label>
            <Input id="ql-emi" type="number" inputMode="decimal" value={emi} onChange={(e) => setEmi(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Paid</Label>
            <Select value={frequency} onValueChange={(v) => setFrequency(v as typeof frequency)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Monthly">Monthly</SelectItem>
                <SelectItem value="Fortnightly">Fortnightly</SelectItem>
                <SelectItem value="Weekly">Weekly</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ql-day">Repayment day (1–31)</Label>
            <Input id="ql-day" type="number" inputMode="numeric" min={1} max={31} value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ql-next">Next repayment date</Label>
            <Input id="ql-next" type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
          </div>
          <div className="col-span-2 flex items-center justify-between rounded-md border p-2">
            <Label htmlFor="ql-dd" className="cursor-pointer">
              Direct debit
              <span className="block text-xs font-normal text-muted-foreground">Off = you transfer it manually</span>
            </Label>
            <Switch id="ql-dd" checked={directDebit} onCheckedChange={setDirectDebit} />
          </div>
          <div className="col-span-2 space-y-1">
            <Label htmlFor="ql-acct">Paid from account</Label>
            <Input id="ql-acct" placeholder="e.g. Offset ····6524" value={account} onChange={(e) => setAccount(e.target.value)} />
          </div>
          <p className="col-span-2 text-xs text-muted-foreground">
            For a weekly or fortnightly loan, still enter the monthly equivalent — each repayment is worked out from it.
          </p>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <AddLoanDialog
            loan={loan}
            trigger={
              <Button type="button" variant="ghost">
                More loan details
              </Button>
            }
          />
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={save}>Save</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
