import { useMemo, useState } from "react";
import { CalendarCheck2, Landmark, Paperclip, Plus, Settings2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BillDetailDialog } from "@/components/BillDetailDialog";
import { AddBillDialog } from "@/components/AddBillDialog";
import { AddTransactionDialog } from "@/components/AddTransactionDialog";
import { ausFinancialYear, billOwed, buildFyOptions, fmtCurrency, fyRange, isBillOverdue, todayISO } from "@/lib/calculations";
import {
  BILL_LINE_LABEL,
  buildFyBillTracker,
  buildLoanTrackerRows,
  effectiveBillSchedule,
  type LoanTrackerRow,
  type TrackerRow,
  type TrackerSlot,
} from "@/lib/fyBillTracker";
import { propertyLabel } from "@/lib/format";
import { openBillDocument } from "@/lib/files";
import {
  invoiceStatusMap,
  matchRechargeInvoices,
  slotDocuments,
  slotRecharge,
  type RechargeInfo,
  type SlotDocument,
} from "@/lib/trackerRecharge";
import type {
  BillScheduleFrequency,
  BillScheduleLine,
  BillScheduleStatus,
  BillScheduleType,
  BillType,
  Expense,
  InsurancePolicy,
  LedgerEntry,
  Loan,
  Property,
  PropertyBill,
  Tenant,
} from "@/lib/types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const shortDate = (iso?: string) =>
  iso ? `${parseInt(iso.slice(8, 10), 10)} ${MONTHS[parseInt(iso.slice(5, 7), 10) - 1]}` : "";
export const money = (n?: number) => fmtCurrency(Math.round(n ?? 0)).replace(/\.00$/, "");

const STATUS_LABEL: Record<BillScheduleStatus, string> = {
  expected: "Expected",
  not_applicable: "Not applicable",
  not_taken: "Not taken",
};

export const STATE_CLASS: Record<TrackerSlot["state"], string> = {
  paid: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  part: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  due: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300",
  overdue: "border-destructive/50 bg-destructive/10 text-destructive",
  missing: "border-dashed border-destructive/60 text-destructive",
  upcoming: "border-dashed text-muted-foreground",
  na: "bg-muted/50 text-muted-foreground",
  unconfirmed: "border-dashed bg-muted/40 text-foreground/80",
};

/** "Instalment 3" → "Inst 3"; untitled bills fall back to their due month. */
const instalmentLabel = (b: PropertyBill) =>
  b.label ? b.label.replace(/^Instalment\s*/i, "Inst ") : `Due ${shortDate(b.dueDate)}`;

function billChip(b: PropertyBill): { state: TrackerSlot["state"]; text: string } {
  if (b.status === "Paid") return { state: "paid", text: `Paid ${money(b.paidAmount ?? b.amount)} · ${shortDate(b.paidDate ?? b.dueDate)}` };
  const owed = billOwed(b);
  const state = isBillOverdue(b) ? "overdue" : "due";
  return { state, text: `${state === "overdue" ? "Overdue" : "Due"} ${shortDate(b.dueDate)} · ${money(owed)}` };
}

function loanSlotText(slot: TrackerSlot): string {
  switch (slot.state) {
    case "paid":
      return `Paid ${money(slot.amount)} · ${shortDate(slot.date)}`;
    case "unconfirmed":
      return `${shortDate(slot.date)} · ${money(slot.amount)} · unconfirmed`;
    case "due":
      return `Next ${shortDate(slot.date)} · ${money(slot.amount)}`;
    case "upcoming":
      return `${shortDate(slot.date)} · ${money(slot.amount)}`;
    default:
      return "—";
  }
}

const RECHARGE_CLASS: Record<RechargeInfo["state"], string> = {
  paid: "text-emerald-700 dark:text-emerald-300",
  part: "text-amber-700 dark:text-amber-300",
  unpaid: "text-amber-700 dark:text-amber-300",
  invoiced: "text-foreground/80",
  not_invoiced: "text-destructive",
  no_recharge: "text-muted-foreground",
};

function rechargeText(r: RechargeInfo): string {
  switch (r.state) {
    case "paid":
      return `Tenant paid ${money(r.amount)}`;
    case "part":
      return `Invoiced ${money(r.amount)} · part paid`;
    case "unpaid":
      return `Invoiced ${money(r.amount)} · not paid`;
    case "invoiced":
      return `Invoiced ${money(r.amount)}`;
    case "not_invoiced":
      return "Not invoiced to tenant";
    case "no_recharge":
      return "Not recharged";
  }
}

export function RechargeLine({ info }: { info?: RechargeInfo }) {
  if (!info) return null;
  return (
    <span
      className={`mt-0.5 block truncate rounded bg-background/70 px-1 text-[10px] font-medium ${RECHARGE_CLASS[info.state]}`}
      title={
        info.state === "not_invoiced"
          ? "Open the bill and tick Recharge to tenant on the usage line, or say no recharge is needed"
          : info.invoices.map((i) => `${i.chargeType} invoice ${money(i.amountDue)} issued ${i.dateIssued}, due ${i.dueDate}`).join("\n") || undefined
      }
    >
      {rechargeText(info)}
    </span>
  );
}

/** Opens the document(s) behind a chip — the bill PDF, or the agent statement a payment was read
 * off. One document opens straight away; several give a short list to pick from. */
export function DocButton({ docs }: { docs: SlotDocument[] }) {
  if (docs.length === 0) return null;
  const cls =
    "absolute right-1 top-1 rounded p-0.5 text-current opacity-70 transition-opacity hover:bg-background/80 hover:opacity-100";
  if (docs.length === 1) {
    const d = docs[0];
    return (
      <button
        type="button"
        className={cls}
        aria-label={`Open ${d.label}`}
        title={`Open ${d.label}${d.fileName ? ` (${d.fileName})` : ""}`}
        onClick={() => void openBillDocument(d.fileName, d.fileData)}
      >
        <Paperclip className="h-3.5 w-3.5" />
      </button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={cls} aria-label={`Open documents (${docs.length})`} title="Open a document">
          <Paperclip className="h-3.5 w-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {docs.map((d) => (
          <DropdownMenuItem key={d.fileData} onSelect={() => void openBillDocument(d.fileName, d.fileData)}>
            <Paperclip className="mr-2 h-3.5 w-3.5" />
            <span className="max-w-[16rem] truncate">{d.label}{d.fileName ? ` — ${d.fileName}` : ""}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function slotText(slot: TrackerSlot, row: TrackerRow): string {
  const rent = row.line.type === "Rent";
  switch (slot.state) {
    case "paid":
      if (slot.coveredByAnnual) return "Paid (yearly)";
      return `${rent ? "Received" : "Paid"} ${money(slot.amount)}${slot.date && !rent ? ` · ${shortDate(slot.date)}` : ""}`;
    case "part":
      return `Part ${money(slot.amount)} of ${money(slot.expected)}`;
    case "due":
      return `Due ${shortDate(slot.date)} · ${money(slot.amount)}`;
    case "overdue":
      return `Overdue ${shortDate(slot.date)} · ${money(slot.amount)}`;
    case "missing":
      return rent ? "No rent recorded" : "Bill missing";
    case "upcoming":
      return rent ? (slot.expected ? `Expect ${money(slot.expected)}` : "—") : "Not yet";
    case "na":
      return row.line.status === "not_taken" ? "Not taken" : row.line.status === "not_applicable" ? "Not applicable" : "No tenant";
    case "unconfirmed":
      return "—";
  }
}

export function FyBillTracker({
  property,
  bills,
  expenses,
  ledger,
  tenants,
  insurancePolicies,
  loans = [],
}: {
  property: Property;
  bills: PropertyBill[];
  expenses: Expense[];
  ledger: LedgerEntry[];
  tenants: Tenant[];
  insurancePolicies: InsurancePolicy[];
  loans?: Loan[];
}) {
  const { state } = useStore();
  const [fy, setFy] = useState(() => ausFinancialYear(todayISO()));
  const [setupOpen, setSetupOpen] = useState(false);
  const [addBillType, setAddBillType] = useState<BillType | null>(null);
  const schedule = effectiveBillSchedule(property, insurancePolicies, tenants);
  const rows = buildFyBillTracker({ schedule, fy, bills, expenses, ledger, tenants, units: property.units ?? [] });
  const unassigned = rows.filter((r) => r.dwelling?.unassigned).length;
  const loanRows = buildLoanTrackerRows({ loans, statements: state.loanStatements ?? [], fy });
  const fyOptions = buildFyOptions(4);
  // Which tenant invoice each recharged bill line raised, and whether the tenant has paid it.
  const invoices = state.invoices ?? [];
  const matched = useMemo(() => matchRechargeInvoices(bills, expenses, invoices), [bills, expenses, invoices]);
  const statuses = useMemo(
    () => invoiceStatusMap(tenants, ledger, invoices, state.rentChanges ?? []),
    [tenants, ledger, invoices, state.rentChanges],
  );
  const rechargeFor = (slotBills: PropertyBill[], slotExpenses: Expense[], type: string) =>
    slotRecharge(slotBills, slotExpenses, matched, statuses, { isWater: type === "Water", hasTenant: tenants.length > 0 });

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarCheck2 className="h-4 w-4" /> FY bills
        </CardTitle>
        <div className="flex items-center gap-2">
          <Select value={fy} onValueChange={setFy}>
            <SelectTrigger className="h-8 w-[130px]" aria-label="Financial year">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {fyOptions.map((o) => (
                <SelectItem key={o} value={o}>
                  FY {o.slice(0, 4)}-{o.slice(7, 9)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => setSetupOpen(true)}>
            <Settings2 className="h-3.5 w-3.5" /> Set up
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {rows.map((row) => (
          <div key={row.label} className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
              <span className="font-medium">
                {row.label}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {row.line.status === "expected" ? row.line.frequency.toLowerCase() : ""}
                </span>
              </span>
              {row.line.status === "expected" && (
                <span className="text-xs text-muted-foreground">
                  {row.line.type === "Rent" ? "Received" : "Paid"} {money(row.paidTotal)}
                  {row.expectedTotal ? ` of ~${money(row.expectedTotal)}` : ""}
                  {row.owedTotal > 0 ? ` · ${money(row.owedTotal)} due` : ""}
                  {row.missingCount > 0 && row.line.type !== "Rent" ? ` · ${row.missingCount} missing` : ""}
                </span>
              )}
            </div>
            {row.slots.length === 1 && row.slots[0].bills.length > 1 ? (
              <InstalmentChips
                slot={row.slots[0]}
                fy={fy}
                property={property}
                rechargeFor={(b) => rechargeFor([b], [], row.line.type)}
              />
            ) : (
            <div
              className={
                row.slots.length === 12
                  ? "grid grid-cols-3 gap-1.5 sm:grid-cols-4 xl:grid-cols-6"
                  : row.slots.length === 4
                    ? "grid grid-cols-2 gap-1.5 sm:grid-cols-4"
                    : "grid grid-cols-1 gap-1.5 sm:grid-cols-2"
              }
            >
              {row.slots.map((slot) => (
                <Slot
                  key={slot.key}
                  slot={slot}
                  row={row}
                  property={property}
                  recharge={row.line.type === "Rent" ? undefined : rechargeFor(slot.bills, slot.expenses, row.line.type)}
                  onAddBill={() => setAddBillType(row.line.type as BillType)}
                />
              ))}
            </div>
            )}
          </div>
        ))}
        {unassigned > 0 && (
          <p className="rounded-md border border-dashed p-2 text-xs text-muted-foreground">
            {unassigned} tenant{unassigned === 1 ? " has" : "s have"} no dwelling set. Edit the tenant in the Rental Hub and pick
            their dwelling so rent is tracked per dwelling (one tenant at a time each).
          </p>
        )}
        {loanRows.map((r) => (
          <LoanRow key={r.loan.id} row={r} />
        ))}
        <p className="text-xs text-muted-foreground">
          Bills and payments are matched by type and due/paid date. Use <span className="font-medium">Set up</span> to
          mark anything this property doesn't have (e.g. insurance not taken) or change how it's paid.
        </p>
      </CardContent>
      {setupOpen && (
        <BillScheduleDialog
          property={property}
          schedule={schedule}
          onClose={() => setSetupOpen(false)}
        />
      )}
      {addBillType && (
        <AddBillDialog
          key={addBillType}
          propertyId={property.id}
          defaultBillType={addBillType}
          hideTrigger
          open
          onOpenChange={(o) => !o && setAddBillType(null)}
        />
      )}
    </Card>
  );
}

function Slot({
  slot,
  row,
  property,
  recharge,
  onAddBill,
}: {
  slot: TrackerSlot;
  row: TrackerRow;
  property: Property;
  recharge?: RechargeInfo;
  onAddBill: () => void;
}) {
  const docs = slotDocuments(slot);
  const chip = <SlotChip slot={slot} row={row} property={property} recharge={recharge} hasDocs={docs.length > 0} onAddBill={onAddBill} />;
  if (docs.length === 0) return chip;
  return (
    <div className="relative">
      {chip}
      <DocButton docs={docs} />
    </div>
  );
}

function SlotChip({
  slot,
  row,
  property,
  recharge,
  hasDocs,
  onAddBill,
}: {
  slot: TrackerSlot;
  row: TrackerRow;
  property: Property;
  recharge?: RechargeInfo;
  hasDocs: boolean;
  onAddBill: () => void;
}) {
  const body = (
    <>
      <span className="block text-[10px] uppercase tracking-wide opacity-70">{slot.label === "FY" ? "Year" : slot.label}</span>
      <span className="block truncate font-medium">{slotText(slot, row)}</span>
      <RechargeLine info={recharge} />
    </>
  );
  const cls = `w-full rounded-md border px-2 py-1.5 text-left text-xs ${hasDocs ? "pr-6" : ""} ${STATE_CLASS[slot.state]}`;
  const title = [
    ...slot.bills.map((b) => `${b.label ?? b.billType} — ${money(b.amount)} due ${b.dueDate} (${b.status})`),
    ...slot.expenses.map((e) => `${e.itemName} — ${money(e.cost)} on ${e.paidDate ?? e.date}`),
  ].join("\n");

  if (slot.bills.length > 0) {
    return (
      <BillDetailDialog
        bill={slot.bills[0]}
        propertyLabel={propertyLabel(property)}
        trigger={
          <button type="button" className={`${cls} transition-opacity hover:opacity-80`} title={title}>
            {body}
          </button>
        }
      />
    );
  }
  if (slot.expenses.length > 0) {
    return (
      <AddTransactionDialog
        expense={slot.expenses[0]}
        trigger={
          <button type="button" className={`${cls} transition-opacity hover:opacity-80`} title={title}>
            {body}
          </button>
        }
      />
    );
  }
  if (slot.state === "missing" && row.line.type !== "Rent") {
    return (
      <button
        type="button"
        className={`${cls} transition-colors hover:bg-destructive/10`}
        onClick={onAddBill}
        title="Add this bill"
      >
        {body}
      </button>
    );
  }
  return (
    <div className={cls} title={title || undefined}>
      {body}
    </div>
  );
}

/** A yearly bill paid by instalments: one chip per instalment, marking those due outside this FY
 * (a land tax plan running Apr–Dec straddles 30 June). */
function InstalmentChips({
  slot,
  fy,
  property,
  rechargeFor,
}: {
  slot: TrackerSlot;
  fy: string;
  property: Property;
  rechargeFor: (b: PropertyBill) => RechargeInfo | undefined;
}) {
  const { start, end } = fyRange(fy);
  return (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-5">
      {slot.bills.map((b) => {
        const chip = billChip(b);
        const where = b.dueDate < start ? " · prev FY" : b.dueDate > end ? " · next FY" : "";
        const docs = slotDocuments({ bills: [b], expenses: [] });
        return (
          <div key={b.id} className="relative">
          <BillDetailDialog
            bill={b}
            propertyLabel={propertyLabel(property)}
            trigger={
              <button
                type="button"
                className={`w-full rounded-md border px-2 py-1.5 text-left text-xs transition-opacity hover:opacity-80 ${docs.length ? "pr-6" : ""} ${STATE_CLASS[chip.state]}`}
                title={`${b.label ?? b.billType} — ${money(b.amount)} due ${b.dueDate} (${b.status})`}
              >
                <span className="block text-[10px] uppercase tracking-wide opacity-70">
                  {instalmentLabel(b)}
                  {where}
                </span>
                <span className="block truncate font-medium">{chip.text}</span>
                <RechargeLine info={rechargeFor(b)} />
              </button>
            }
          />
          <DocButton docs={docs} />
          </div>
        );
      })}
    </div>
  );
}

function LoanRow({ row }: { row: LoanTrackerRow }) {
  const { loan } = row;
  const acct = loan.accountNumber ? ` ····${loan.accountNumber.slice(-4)}` : "";
  const from = loan.linkedBankAccount?.trim();
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="flex items-center gap-1.5 font-medium">
          <Landmark className="h-3.5 w-3.5 text-muted-foreground" />
          {loan.bankName} loan{acct}
          <span className="text-xs font-normal text-muted-foreground">
            {(loan.repaymentFrequency ?? "Monthly").toLowerCase()} {money(row.perRepayment)}
          </span>
        </span>
        <span className="text-xs text-muted-foreground">
          {row.next ? `Next ${shortDate(row.next.date)} · ${money(row.next.amount)}` : ""}
          {row.paidTotal > 0 ? ` · ${money(row.paidTotal)} recorded this FY` : ""}
        </span>
      </div>
      <div className="text-xs">
        <span
          className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground/80"
        >
          {loan.isDirectDebit ? "Direct debit" : "Manual transfer"}
        </span>
        <span className="ml-1.5 text-muted-foreground">
          {from ? `From: ${from}` : "Paying account not set — add it on the loan"}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 xl:grid-cols-6">
        {row.slots.map((slot) => (
          <div
            key={slot.key}
            className={`w-full rounded-md border px-2 py-1.5 text-left text-xs ${STATE_CLASS[slot.state]}`}
            title={slot.state === "unconfirmed" ? "No loan statement on file for this month yet — upload the statement (or record the repayment on the loan) to confirm it" : undefined}
          >
            <span className="block text-[10px] uppercase tracking-wide opacity-70">{slot.label}</span>
            <span className="block truncate font-medium">{loanSlotText(slot)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const ADDABLE: BillScheduleType[] = ["Council Rates", "Land Tax", "Water", "Insurance", "Strata", "Electricity", "Gas", "Other", "Rent"];

function BillScheduleDialog({
  property,
  schedule,
  onClose,
}: {
  property: Property;
  schedule: BillScheduleLine[];
  onClose: () => void;
}) {
  const { updateProperty } = useStore();
  const [lines, setLines] = useState<BillScheduleLine[]>(() => schedule.map((l) => ({ ...l })));
  const patch = (i: number, p: Partial<BillScheduleLine>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const unused = ADDABLE.filter((t) => !lines.some((l) => l.type === t));

  const save = () => {
    updateProperty(property.id, {
      billSchedule: lines.map((l) => ({
        type: l.type,
        status: l.status,
        frequency: l.frequency,
        ...(l.expectedAmount && l.expectedAmount > 0 ? { expectedAmount: l.expectedAmount } : {}),
      })),
    });
    toast.success("Bill schedule saved");
    onClose();
  };
  const reset = () => {
    updateProperty(property.id, { billSchedule: null });
    toast.success("Back to the suggested bills");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Bills for {propertyLabel(property)}</DialogTitle>
          <DialogDescription>
            What this property pays (and earns) each financial year. Mark a line "Not taken" or "Not applicable"
            so it shows as reviewed instead of missing.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {lines.map((l, i) => (
            <div key={l.type} className="grid grid-cols-2 items-end gap-2 rounded-md border p-2 sm:grid-cols-[1fr_9rem_8rem_8rem_auto]">
              <div className="col-span-2 text-sm font-medium sm:col-span-1 sm:self-center">{BILL_LINE_LABEL[l.type]}</div>
              <label className="space-y-1 text-xs text-muted-foreground">
                Status
                <Select value={l.status} onValueChange={(v) => patch(i, { status: v as BillScheduleStatus })}>
                  <SelectTrigger className="h-8 text-foreground"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(STATUS_LABEL) as BillScheduleStatus[]).map((s) => (
                      <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-1 text-xs text-muted-foreground">
                Paid
                <Select
                  value={l.frequency}
                  onValueChange={(v) => patch(i, { frequency: v as BillScheduleFrequency })}
                  disabled={l.status !== "expected"}
                >
                  <SelectTrigger className="h-8 text-foreground"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Quarterly">Quarterly</SelectItem>
                    <SelectItem value="Annual">Yearly</SelectItem>
                    <SelectItem value="Monthly">Monthly</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-1 text-xs text-muted-foreground">
                ~ per year ($)
                <Input
                  type="number"
                  inputMode="decimal"
                  className="h-8 text-foreground"
                  placeholder={l.type === "Rent" ? "From tenants" : "Optional"}
                  disabled={l.status !== "expected" || l.type === "Rent"}
                  value={l.expectedAmount ?? ""}
                  onChange={(e) => patch(i, { expectedAmount: e.target.value === "" ? undefined : Number(e.target.value) })}
                />
              </label>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 justify-self-end"
                aria-label={`Remove ${BILL_LINE_LABEL[l.type]}`}
                onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {unused.length > 0 && (
            <Select
              value=""
              onValueChange={(v) =>
                setLines((ls) => [
                  ...ls,
                  { type: v as BillScheduleType, status: "expected", frequency: v === "Rent" ? "Monthly" : "Quarterly" },
                ])
              }
            >
              <SelectTrigger className="h-8 w-full sm:w-56">
                <span className="flex items-center gap-1 text-sm"><Plus className="h-3.5 w-3.5" /> Add a bill line</span>
              </SelectTrigger>
              <SelectContent>
                {unused.map((t) => (
                  <SelectItem key={t} value={t}>{BILL_LINE_LABEL[t]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="ghost" onClick={reset} disabled={!property.billSchedule}>
            Reset to suggested
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="button" onClick={save}>Save</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
