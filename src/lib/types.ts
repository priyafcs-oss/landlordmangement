export type RentFrequency = "Weekly" | "Fortnightly" | "Monthly";
export type Weekday = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";
export type LeaseDuration = "6 Months" | "12 Months" | "Periodic";
export type RepaymentFrequency = "Weekly" | "Fortnightly" | "Monthly";

/** ATO-aligned expense category taxonomy, grouped by tax treatment. Running Expenses are the
 * only group claimable as an immediate deduction in the year incurred — Depreciation lines are
 * informational (the real depreciation schedule lives in DepreciationItem), Cost Base (Capital)
 * items add to the property's cost base for a future CGT calculation rather than reducing this
 * year's taxable income, and Non-Deductible items (private-use travel, loan principal) are
 * tracked as spending but never claimed. See categoryGroupOf/expenseCategoryToTaxCategory in
 * calculations.ts for how a chosen category maps onto the coarser two-value taxCategory field. */
export const CATEGORY_GROUPS = {
  "Running Expenses": [
    "Advertising for Tenants",
    "Body Corporate Fees",
    "Borrowing Expenses",
    "Cleaning",
    "Council Rates",
    "Gardening / Lawn Mowing",
    "Insurance",
    "Interest on Loan",
    "Land Tax",
    "Legal Fees",
    "Pest Control",
    "Property Agent Fees",
    "Repairs & Maintenance",
    "Strata Levies",
    "Water Charges",
    "Electricity",
    "Gas",
    "Telephone / Internet",
    "Tax Agent / Accounting Fees",
    "Letting Fees",
    "Sundry Rental Expenses",
  ],
  Depreciation: ["Depreciation - Plant & Equipment (Div 40)", "Capital Works Deduction (Div 43)"],
  "Cost Base (Capital)": [
    "Purchase Cost",
    "Capital Improvement",
    "Initial Repairs (Capital)",
    "Stamp Duty",
    "Conveyancer Fees",
    "Conveyancing / Legal (Purchase)",
    "Buyer's Agent Fee",
    "Building / Pest Inspection (Purchase)",
    "Selling Agent's Commission",
    "Selling Costs (Marketing / Auction / Staging)",
  ],
  "Non-Deductible": ["Travel Expenses", "Loan Principal Repayment", "Other Expense"],
} as const;
export type CategoryGroup = keyof typeof CATEGORY_GROUPS;
export type ExpenseCategory = (typeof CATEGORY_GROUPS)[CategoryGroup][number];
export const EXPENSE_CATEGORIES = Object.values(CATEGORY_GROUPS).flat() as ExpenseCategory[];

/** Categories for an Expense row with direction: "Income" — a separate list from ExpenseCategory
 * since none of the ATO expense/deduction taxonomy above applies to money coming in. "Other Rental
 * Income" is the catch-all for anything recharged/reimbursed by a tenant outside the rent itself
 * (e.g. a water-usage reimbursement) that isn't worth its own category. */
export const INCOME_CATEGORIES = ["Gross Rent", "Other Rental Income", "Bond Claimed", "Sale Proceeds (Capital)"] as const;
export type IncomeCategory = (typeof INCOME_CATEGORIES)[number];
/** Which group a category belongs to — undefined for a legacy/unrecognised value (e.g. an
 * expense saved before this taxonomy existed). */
export function categoryGroupOf(category?: string | null): CategoryGroup | undefined {
  for (const [group, items] of Object.entries(CATEGORY_GROUPS)) {
    if ((items as readonly string[]).includes(category ?? "")) return group as CategoryGroup;
  }
  return undefined;
}

export interface Property {
  id: string;
  address: string;
  purchasePrice: number;
  currentValue: number;
  purchaseDate?: string;
  /** Optional short unique code tenants type into public maintenance form */
  tenantCode?: string;
  /** Display name shown instead of the raw address when set. */
  alias?: string;
  managerName?: string;
  managerPhone?: string;
  managerEmail?: string;
  /** Account references used for auto-matching inbound bills to this property. */
  councilRateRef?: string;
  waterAccountRef?: string;
  stampDuty?: number;
  deposit?: number;
  /** Set once the property has been sold — mirrors the Asset's "Sold" status. Simplified disposal
   * record (sale price, date, selling costs) for reference, not a full CGT calculation. */
  saleDate?: string;
  salePrice?: number;
  sellingCosts?: number;
  lotSize?: string;
  physicalAttributes?: string;
  // Optional inline "primary loan" metadata (used by the Housekeeping tab).
  lender?: string;
  loanAccountRef?: string;
  loanBalance?: number;
  interestRate?: number;
  repaymentFrequency?: RepaymentFrequency;
  // Annual running-cost budget figures, used across the property's finances.
  councilRatesAnnual?: number;
  waterRatesAnnual?: number;
  insuranceAnnual?: number;
  strataFeesAnnual?: number;
  landTaxAnnual?: number;
  repairsMaintenanceAnnual?: number;
  pmFeePercent?: number;
  notes?: string;
  photos?: { name: string; data: string }[];
  videos?: { name: string; data: string }[];
  // Premises-level disclosures required on a standard NSW residential tenancy agreement —
  // captured once per property, reused automatically for every future tenant.
  maxOccupants?: number;
  premisesInclusions?: string;
  smokeAlarmType?: "Hardwired" | "Battery";
  smokeAlarmBatteryReplaceable?: boolean;
  smokeAlarmBatteryType?: string;
  smokeAlarmBackupBatteryReplaceable?: boolean;
  smokeAlarmBackupBatteryType?: string;
  strataResponsibleForSmokeAlarms?: boolean;
  strataBylawsApply?: boolean;
  electricalRepairsContactName?: string;
  electricalRepairsContactPhone?: string;
  plumbingRepairsContactName?: string;
  plumbingRepairsContactPhone?: string;
  otherRepairsContactName?: string;
  otherRepairsContactPhone?: string;
  waterUsagePaidSeparately?: boolean;
  electricityEmbeddedNetwork?: boolean;
  gasEmbeddedNetwork?: boolean;
  hasSwimmingPool?: boolean;
  /** How often this property should be routinely inspected. Unset falls back to the app default (6 months). */
  inspectionFrequencyMonths?: number;
  /** Ownership structure this property is held under (individual/joint/trust/SMSF/company). */
  entityId?: string;
  occupancyType?: "Investment" | "PPOR";
  /** Mirror row in the generic `assets` register — kept in sync by the store, not a separate source of truth. */
  assetId?: string;
  strataLevyAmount?: number;
  strataLevyFrequency?: "Quarterly" | "Annually";
  insurerName?: string;
  insurancePolicyNumber?: string;
  insurancePremium?: number;
  insuranceRenewalDate?: string;
  insuranceSumInsured?: number;
  smokeAlarmCheckDueDate?: string;
  poolSafetyCertExpiry?: string;
  electricalSafetyCertExpiry?: string;
  gasSafetyCertExpiry?: string;
  // Domain API-fillable property attributes (also editable by hand).
  bedrooms?: number;
  bathrooms?: number;
  carSpaces?: number;
  landSizeSqm?: number;
  /** Domain's own category, e.g. "House" | "Townhouse" | "Unit" — distinct from dwellingConfiguration below. */
  domainPropertyType?: string;
  /** One title holding more than one dwelling (a house + granny flat, or a genuine dual-key build).
   * Purchase price/loan/cost base stay on this one Property record either way — only `units` below
   * changes, giving each dwelling its own address/bedroom count for tenant-facing purposes. */
  dwellingConfiguration?: "House" | "Dual Key" | "House + Granny Flat";
  units?: PropertyUnit[];
  /** The bills expected every financial year and how each is paid — drives the FY bills tracker
   * on the property Overview. Unset/null = defaults (see defaultBillSchedule in fyBillTracker.ts). */
  billSchedule?: BillScheduleLine[] | null;
}

export type BillScheduleType = BillType | "Rent";
/** expected = track it; not_applicable = this property never has it; not_taken = e.g. no
 * insurance policy taken out — both still count as "reviewed" on the tracker. */
export type BillScheduleStatus = "expected" | "not_applicable" | "not_taken";
export type BillScheduleFrequency = "Annual" | "Quarterly" | "Monthly";
export interface BillScheduleLine {
  type: BillScheduleType;
  status: BillScheduleStatus;
  frequency: BillScheduleFrequency;
  /** Roughly what this costs (or earns, for Rent) per financial year — optional. */
  expectedAmount?: number;
}

/** One dwelling on a multi-dwelling title — see Property.dwellingConfiguration/units. Its own
 * tenancy, rent, managing agent and expenses scope to this `id` via Tenant/Provider/Expense/
 * PropertyBill.unitId; whole-property shared costs (council rates, land tax, building insurance)
 * simply never set a unitId, they aren't artificially split across units. */
export interface PropertyUnit {
  id: string;
  label: string;
  address?: string;
  bedrooms?: number;
  bathrooms?: number;
  carSpaces?: number;
  notes?: string;
}

/**
 * A simplified depreciation line for a property — NOT a full ATO Div 40/43 engine (no low-value
 * pooling, no part-year private-use apportionment beyond first-year day-counting, no pre-2017 150%
 * diminishing-value rate). Prime Cost annual claim = purchaseCost / effectiveLifeYears; Diminishing
 * Value uses a standard 200%-declining-balance projection — see buildDepreciationSchedule.
 */
export interface DepreciationItem {
  id: string;
  assetId: string;
  description: string;
  purchaseCost: number;
  effectiveLifeYears: number;
  purchaseDate?: string;
  method?: "Diminishing Value" | "Prime Cost";
  division?: "Div 40" | "Div 43";
  /** This item's Year 1..N claim schedule, materialized (and hand-editable) at save time in the
   * "Add depreciation report" dialog — index 0 is Year 1. Once saved it's the permanent record,
   * not re-derived from purchaseCost/effectiveLifeYears/method on every read: those may have
   * already fed a lodged tax return, so a later tweak to the projection formula (buildDepreciation
   * Schedule's itemAnnualClaims) must never silently change a historical item's numbers. Absent on
   * items saved before this field existed — those still fall back to the live formula. */
  annualClaims?: number[];
  /** The report's own Year 1..N Div 40/Div 43 totals as reviewed/edited once in the "Add
   * depreciation report" dialog — identical across every item sharing one reportId (same
   * denormalization as quantitySurveyor/reportDate/etc. below). This is the authoritative
   * schedule for the report: buildDepreciationSchedule reads a reportId group from here rather
   * than re-summing each item's own annualClaims, so the property's depreciation totals always
   * match what was actually reviewed against the report, even if that differs slightly from a
   * straight per-item allocation (rounding, or a figure corrected only at the report level). */
  reportAnnualSummary?: { div40: number; div43: number }[];
  /** Items added together via one "Add depreciation report" upload share one id — same
   * denormalized-grouping pattern as PropertyBill.billGroupId, no separate report table. */
  reportId?: string;
  quantitySurveyor?: string;
  reportReference?: string;
  reportDate?: string;
  effectiveFrom?: string;
  sourceFileName?: string;
  sourceFileData?: string;
  /** Set when this item was created by "assessing" an existing Expense as a capital purchase
   * rather than entered from scratch — links back to the Expense whose taxCategory/category was
   * flipped to Capital Works/Depreciation at the same time, so the two never silently disagree
   * (the expense staying an immediate deduction while this item also claims the same cost). Same
   * link-back idea as LoanStatement.expenseId, just the reverse direction (there: an Expense is
   * created FROM a statement; here: a DepreciationItem is created FROM an existing Expense). */
  sourceExpenseId?: string;
}

/** One point-in-time value for an asset — captured automatically whenever currentValue changes,
 * building real history forward from today rather than any backfilled guess. */
export interface ValuationSnapshot {
  id: string;
  assetId: string;
  date: string;
  value: number;
}

export interface LoanBalanceSnapshot {
  id: string;
  loanId: string;
  date: string;
  balance: number;
}

/** One row per applied "loan_statement" AI proposal — richer than LoanBalanceSnapshot (which
 * only ever captures date+balance): carries the interest/principal split for that statement
 * period and a link back to the source PDF, driving the per-loan Statement History chart/list. */
export interface LoanStatement {
  id: string;
  created_at?: string;
  loanId: string;
  propertyId?: string;
  periodStart?: string;
  periodEnd?: string;
  /** Balance immediately before this entry's repayment — only ever set on a manually-recorded
   * entry (AddLoanStatementDialog); AI-reviewed statements only ever stated the closing balance. */
  openingBalance?: number;
  interestCharged?: number;
  principalPaid?: number;
  repaymentsMade?: number;
  closingBalance?: number;
  /** A one-off lender fee (e.g. redraw, discharge, valuation) charged alongside a repayment —
   * posted as its own "Borrowing Expenses" line, distinct from interestCharged's "Interest on
   * Loan" one. Only ever set on a manually-recorded entry. */
  eligibleLenderFee?: number;
  /** Free-text note on a manually-recorded entry (e.g. "August private loan repayment") — AI-
   * reviewed statements have no equivalent field. */
  description?: string;
  sourceFileName?: string;
  sourceFileData?: string;
  /** Which ai_intake_proposals row this came from — traceability only, nothing reads it back.
   * Unset for a manually-recorded entry (AddLoanStatementDialog). */
  proposalId?: string;
  /** The deductible Expense this line's interest was posted as, when any — lets deleting this
   * statement row also offer to remove the matching interest expense instead of leaving it
   * orphaned. Undefined for lines with no interest posted. */
  expenseId?: string;
  /** Same idea as expenseId, but for eligibleLenderFee's own "Borrowing Expenses" line — kept
   * separate since interest and the fee are different tax categories and can be deleted/matched
   * independently. */
  feeExpenseId?: string;
  appliedAt?: string;
}

/**
 * A cash-reserve target. currentBalance is entered manually by the landlord — there's no
 * "Cash Account" asset type yet, so this deliberately doesn't try to link to one; it's just a
 * number you keep updated, checked against a target (a flat amount or N months of expenses).
 */
export type BufferScopeType = "Portfolio" | "Entity" | "Asset";

export interface CashBuffer {
  id: string;
  scopeType: BufferScopeType;
  scopeId?: string;
  label: string;
  targetAmount?: number;
  targetMonths?: number;
  currentBalance: number;
}

export type BankAccountType = "Transaction" | "Savings" | "Offset";

/** A cash bank account held under an Entity — Institution/BSB/account number/balance, entered
 * manually now (no live bank feed yet). Deliberately separate from Loan, which already has its
 * own dedicated add/edit workflow (AI document extraction, statement history, offset tracking)
 * — a cash account here never risks being confused with, or overwriting, a loan account. */
export interface BankAccount {
  id: string;
  created_at?: string;
  updatedAt?: string;
  entityId: string;
  institution?: string;
  accountName: string;
  accountType?: BankAccountType;
  bsb?: string;
  accountNumber?: string;
  currentBalance: number;
  notes?: string;
}

export const TENANT_DOCUMENT_CATEGORIES = [
  "ID (licence / passport)",
  "Income proof",
  "Rental history / reference",
  "Bank statement",
  "Application form",
  "Other",
] as const;
export type TenantDocumentCategory = (typeof TENANT_DOCUMENT_CATEGORIES)[number];

/** One file in Tenant.tenantDocuments. `name`/`data` follow the {name, data} shape db.ts offloads
 * to Storage automatically. */
export interface TenantDocument {
  id: string;
  category: TenantDocumentCategory;
  name: string;
  data: string;
  uploadedAt: string;
}

export interface Tenant {
  id: string;
  /** Server-set on insert — when this tenant record was created, used by Documents to show
   * "date added" separately from lease/business dates. */
  created_at?: string;
  name: string; // required
  rentAmount: number; // required
  rentFrequency: RentFrequency; // required
  email?: string;
  phone?: string;
  emergencyContactName?: string;
  emergencyContactRelationship?: string;
  emergencyContactPhone?: string;
  /** Legacy free-text fallback */
  emergencyContact?: string;
  permanentAddress?: string;
  noticePeriod?: string; // e.g. "14 days"
  /** Overrides the property's own address on everything this tenant sees (ledger, lease, invoices,
   * tenant portal) — for a title with multiple dwellings (e.g. a house + granny flat sharing one
   * Property record for purchase price/loan/cost base) where each tenant needs a distinct address. */
  unitAddress?: string;
  /** Which PropertyUnit (dwelling) this tenancy is in, when the property has more than one —
   * the authoritative link Transactions/Documents scope by, distinct from the free-text
   * `unitAddress` display override above. Unset on a single-dwelling property. */
  unitId?: string;
  propertyId: string;
  leaseStart?: string;
  rentCycleStartDay?: Weekday;
  /** Date from which this weekly cycle day becomes effective — keeps a custom weekend/weekday
   * pattern from the lease start without rewriting every earlier cycle in the ledger. */
  rentCycleStartDayEffectiveFrom?: string;
  leaseExpiry?: string; // empty string / undefined = Periodic
  leaseDuration?: LeaseDuration;
  /** Set once the tenant has given notice — the date they're actually moving out, distinct from
   * leaseExpiry (a periodic lease has no fixed expiry, but a tenant can still give notice) and
   * from noticePeriod (the contractual notice LENGTH, not this tenancy's own actual move-out
   * date). Undefined until notice is given. `null` clears it: db.ts drops `undefined` from
   * updates, so an emptied field must be sent as null to actually clear the column. */
  vacatingDate?: string | null;
  lastRentIncreaseDate?: string;
  bankReference?: string;
  bankAccountHolder?: string;
  paidUpToDate: string;
  bondAmount?: number;
  bondLodgementDate?: string;
  bondReceiptNumber?: string;
  leaseDocumentFileName?: string;
  leaseDocumentFileData?: string;
  idProofFileName?: string;
  idProofFileData?: string;
  bondTransferFileName?: string;
  bondTransferFileData?: string;
  // Tenancy-specific lease terms (unlike premises disclosures on Property, these can genuinely
  // differ per tenancy at the same property).
  petsAllowed?: boolean;
  petsDescription?: string | null;
  /** `null` clears it (see vacatingDate). */
  additionalLeaseTerms?: string | null;
  /** Application/onboarding paperwork filed against this tenant — ID, income proof, references. */
  tenantDocuments?: TenantDocument[] | null;
  /** Maximum occupants for this tenancy (falls back to Property.maxOccupants). null clears. */
  maxOccupants?: number | null;
  /** ISO date this tenant was archived — hidden from the Rental Hub, still shown (and restorable)
   * under the property's Tenancy tab. null/undefined = active. */
  archivedAt?: string | null;
  /** Full rental ledger PDF snapshotted when the tenant was archived (replaced on re-archive). */
  finalStatementFileName?: string | null;
  finalStatementFileData?: string | null;
  /** Co-tenants beyond the primary `name` — the standard NSW form has slots for tenant 2 and 3. */
  additionalTenants?: ContactPerson[];
  bondPaidTo?: "Landlord" | "Agent" | "NSW Fair Trading";
  landlordConsentsToElectronicService?: boolean;
  tenantConsentsToElectronicService?: boolean;
}

export type LedgerType =
  | "Rent Payment"
  | "Water Invoice"
  | "Maintenance Charge"
  | "Manual Credit"
  | "Adjustment Credit"
  | "Adjustment Debit"
  | "Rent Due";

export interface LedgerEntry {
  id: string;
  tenantId: string;
  date: string;
  type: LedgerType;
  description: string;
  debit: number;
  credit: number;
  /** Server-set on insert — when this row was actually recorded, distinct from its business
   * `date`. Used by Transactions to show "date added". */
  created_at?: string;
  /** Stamped by updateLedger on every edit (see store.tsx) — unset means never edited since it
   * was added, so Transactions falls back to created_at. Not server/trigger-managed. */
  updatedAt?: string;
  newPaidUpToDate?: string;
  manual?: boolean;
  linkedInvoiceId?: string;
  /** Days that this adjustment/payment shifts the paid-up-to date. Used to reverse cleanly on undo. */
  daysShift?: number;
  /** How this entry was posted — unset for historical rows predating this field. */
  source?: "manual" | "bank_feed" | "agent_statement";
  /** The statement/document this payment was read off, when there is one (set for
   * source: "agent_statement" rows) — lets Transactions link straight back to it. `| null` so an
   * edit can explicitly clear it (updateLedger's DB write only drops `undefined` keys). */
  sourceFileName?: string | null;
  sourceFileData?: string | null;
  /** Set when this payment was recorded from a bank account's compiled feed (source:
   * "bank_feed") — the same link Expense carries, see BankAccounts.tsx's buildFeedRows. */
  feedProposalId?: string;
  feedLineIndex?: number;
}

export interface TenantInvoice {
  id: string;
  tenantId: string;
  chargeType: "Water Usage" | "Tenant Damage" | "Other";
  amountDue: number;
  dateIssued: string;
  dueDate: string;
  description?: string;
}

export interface Loan {
  id: string;
  /** Server-set on insert. */
  created_at?: string;
  /** Stamped by updateLoan on every edit (see store.tsx) — unset means never edited since added. */
  updatedAt?: string;
  propertyId: string;
  bankName: string;
  bsb?: string;
  accountNumber?: string;
  /** The lender's own name for this loan product, e.g. "Home Loan", "Investment Loan", "Line of
   * Credit" — free text since wording varies bank to bank. Distinct from loanType (the repayment
   * structure) and purpose (why it was drawn) below. */
  productType?: string;
  loanType?: "Principal & Interest" | "Interest Only";
  purpose?: "Investment" | "Owner Occupied";
  /** What the loan was originally drawn for — distinct from totalBalance, which is the current
   * outstanding amount and the only one of the two that existed before manual entry was added. */
  originalAmount?: number;
  totalBalance: number;
  /** For a line-of-credit/redraw facility — the maximum that can be owing, distinct from the
   * amount actually drawn (totalBalance). */
  creditLimit?: number;
  interestRate: number;
  rateType?: "Variable" | "Fixed";
  monthlyEmi: number;
  repaymentFrequency?: "Weekly" | "Fortnightly" | "Monthly";
  nextRepaymentDate?: string;
  dueDayOfMonth?: number;
  isDirectDebit?: boolean;
  /** Which account repayments are drawn from — free text, not a linked bank-feed account. */
  linkedBankAccount?: string;
  startDate?: string;
  maturityDate?: string;
  /** Whether an offset account exists against this loan — offsetBalance can be 0/unset even when
   * this is true (a newly-opened offset with nothing in it yet). */
  hasOffsetAccount?: boolean;
  /** Cash sitting in an offset account against this loan — reduces the interest it accrues. */
  offsetBalance?: number;
  status?: "Active" | "Paid Off" | "In Arrears";
  notes?: string;
  /** Which Asset this loan is secured against/funds — mirrors propertyId, set for every asset type. */
  assetId?: string;
  /** The offer/contract/approval letter attached when this loan was first added (AddLoanDialog's
   * upload pane) — kept on the loan itself since it documents the loan as a whole, not one
   * statement period. Distinct from LoanStatement.sourceFileName/sourceFileData below, which is
   * per-period statement evidence. */
  sourceFileName?: string;
  sourceFileData?: string;
}

export interface Expense {
  id: string;
  /** Server-set on insert — when this expense was actually recorded, distinct from its business
   * `date`. Used by Documents to show "date added". */
  created_at?: string;
  /** Stamped by updateExpense on every edit (see store.tsx) — unset means never edited since it
   * was added, so Transactions falls back to created_at. Not server/trigger-managed. */
  updatedAt?: string;
  itemName: string;
  cost: number;
  date: string;
  propertyId?: string;
  /** Which Asset this transaction belongs to — set for every asset type, propertyId only for Property. */
  assetId?: string;
  /** Which PropertyUnit (dwelling) this expense is directly attributable to, on a multi-dwelling
   * property — e.g. a granny flat's own repair, or a separately metered unit's utility bill.
   * Unset means a whole-property shared cost (council rates, land tax, building insurance) —
   * never inferred/split automatically, only ever set when the landlord explicitly files it to
   * one dwelling. */
  unitId?: string;
  /** Unset means "Expense" — every historical row is an outgoing. Only Income exists for
   * non-property assets (a gold sale, an ETF dividend) where cost alone can't say which way
   * the money moved; Property expenses never set this. */
  direction?: "Income" | "Expense";
  taxCategory: "Immediate Deduction" | "Capital Works";
  /** The spending category picked at entry time (e.g. "Repairs & Maintenance") — kept alongside
   * taxCategory so Documents can tell a maintenance invoice apart from a management fee. An
   * IncomeCategory value only appears when direction === "Income" (taxCategory is meaningless for
   * those rows and left at its default). */
  category?: ExpenseCategory | IncomeCategory;
  /** Vendor/payee this transaction was paid to (expenses) or received from (income) — e.g. the
   * tradesperson on a repair, the agent/tenant a rent line came from. Free text, separate from the
   * Provider directory (a transaction doesn't have to match a saved Provider record). */
  providerName?: string;
  /** Set when providerName was matched (or manually linked) to a directory Provider — lets
   * payment history/outstanding-invoices roll up on the provider's profile page. */
  providerId?: string;
  /** GST component of `cost`, when known — entered per-line-item on manual transactions. Absent
   * (not zero) for rows where GST was never captured, so a Transactions GST total can tell "no GST
   * on this line" apart from "GST unknown/not entered". */
  gst?: number;
  /** The actual bill/receipt for this specific line, if one was captured separately from the
   * document that first reported it — kept for backward compatibility with every existing reader
   * (Transactions row link, Documents, markBillPaid, ...). Left unset for a line whose only
   * evidence is the statement it was extracted from (see sourceFileName below); a landlord who
   * later forwards the real invoice for one of those attaches it here (or via additionalFiles). */
  /** `| null` (not just optional) so an edit can explicitly clear a previously-attached file —
   * updateExpense's DB write only drops `undefined` keys, so removing a file has to send `null`. */
  invoiceFileName?: string | null;
  invoiceFileData?: string | null;
  /** The statement/letter this line was extracted from, when it's a multi-line document rather
   * than a bill of its own (e.g. an agent statement's deduction, a bank/loan statement's interest
   * line, a PEXA settlement adjustment) — same split ledger_entries already has (see
   * LedgerEntry.sourceFileName). Distinct from invoiceFileName so Transactions can tell "here's
   * the statement this was read off" apart from "here's the actual invoice for this line". */
  sourceFileName?: string | null;
  sourceFileData?: string | null;
  /** Extra files/photos beyond the primary invoice above — same (fileName, fileData) shape,
   * shown/managed alongside it in AddTransactionDialog. `| null` to explicitly clear the last one. */
  additionalFiles?: { fileName: string; fileData: string }[] | null;
  hasWarranty: boolean;
  warrantyExpiry?: string;
  rechargeToTenant: boolean;
  tenantId?: string;
  /** Set once a TenantInvoice has actually been created for the recharge, so re-saving never double-charges. */
  recharged?: boolean;
  status: "needs_review" | "approved" | "paid";
  /** How this expense entered the system — "agent_statement" is a fee/deduction line read off a
   * rent statement, distinct from "email_auto" (a bill forwarded by email) so Transactions can
   * show a landlord exactly where a figure came from. */
  source: "manual" | "email_auto" | "upload" | "agent_statement";
  bpayBillerCode?: string;
  bpayReference?: string;
  referenceNumber?: string;
  periodStart?: string;
  periodEnd?: string;
  notes?: string;
  paidDate?: string;
  /** How this was paid — set when this Expense was created by markBillPaid from the Mark Paid
   * dialog; absent for expenses entered any other way. */
  paymentMethod?: "Bank Transfer" | "BPAY" | "Direct Debit" | "Credit Card" | "Cash" | "Other";
  rawPropertyAddress?: string;
  emailMessageId?: string;
  reviewReason?: string | null;
  sourceSubject?: string;
  sourceEmailBody?: string;
  /** Which ai_intake_proposals row this expense was created from via a Compiled bank feed rather
   * than typed in directly — lets that feed tell "already recorded" apart from "still feed only"
   * for the same line, and lets "Unrecord" find this exact expense to delete. Undefined for every
   * expense entered any other way (manual, agent statement, a plain bill payment, ...).
   * feedLineIndex's meaning depends on which feed created it: BankFeed (kind "bank_statement",
   * portfolio-wide, not property-scoped) uses the plain index into payload.transactions[]; the
   * per-loan LoanCompiledFeed (kind "loan_statement") instead encodes which *component* of a
   * statement line was recorded — `i*2` for the interest/fee component, `i*2+1` for the principal
   * component — since one loan statement line can independently produce both an interest expense
   * and a principal one. */
  feedProposalId?: string;
  feedLineIndex?: number;
}

export interface ChecklistItem {
  label: string;
  result?: "Pass" | "Fail" | "N/A";
  notes?: string;
  photoData?: string;
  photoName?: string;
}

export interface ChecklistRoom {
  name: string;
  items: ChecklistItem[];
}

/** A specific problem noted during/after an inspection — independent of the room checklist, so it can be logged directly off an uploaded third-party report. */
export interface InspectionIssue {
  id: string;
  description: string;
  photoData?: string;
  photoName?: string;
  status: "Open" | "Maintenance Logged" | "Resolved";
  maintenanceRequestId?: string;
  followUpNote?: string;
}

export interface Inspection {
  id: string;
  created_at?: string;
  propertyId: string;
  /** The tenant in place at the time of this inspection — kept explicit so history stays correct across tenant changes. */
  tenantId?: string;
  date: string;
  /** 24h "HH:MM", optional — older inspections and ones booked without a specific time have none. */
  time?: string;
  /** Estimated length of the inspection, in minutes. */
  durationMinutes?: number;
  type: "Entry" | "Routine" | "Exit";
  status: "Scheduled" | "Completed";
  notes?: string;
  fileFileName?: string;
  fileData?: string;
  checklist?: ChecklistItem[];
  rooms?: ChecklistRoom[];
  photos?: { name: string; data: string }[];
  signature?: string;
  issues?: InspectionIssue[];
}

export interface RentChange {
  id: string;
  tenantId: string;
  changeDate: string;
  oldRent: number;
  newRent: number;
}

export interface LeaseHistory {
  id: string;
  created_at?: string;
  tenantId: string;
  originalStartDate: string;
  pastStartDate: string;
  pastEndDate: string;
  pastRent: number;
  pastFrequency: RentFrequency;
  /** The lease document that was active during this past lease period, archived at renewal time. */
  leaseDocumentFileName?: string;
  leaseDocumentFileData?: string;
}

export interface MaintenanceRequest {
  id: string;
  propertyId?: string;
  propertyAddressTyped: string;
  category: string;
  description: string;
  urgency: "Low" | "Medium" | "High";
  photos: { name: string; data: string }[];
  video?: { name: string; data: string };
  status: "Pending" | "Converted" | "Dismissed";
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  createdAt: string;
  /** Marks entries the landlord logged manually vs public form submissions */
  source?: "public" | "landlord";
}

export type ProviderRole =
  | "Council"
  | "Agent"
  | "Insurer"
  | "Trade"
  | "Water"
  | "Electricity"
  | "Gas"
  | "Strata"
  | "Accountant"
  | "Mortgage Broker"
  | "Conveyancer"
  | "Quantity Surveyor"
  | "Pest Control"
  | "Cleaning"
  | "Gardening"
  | "Real Estate Agent"
  | "Other";

/** Display label for each ProviderRole — the stored value stays stable (existing rows, and every
 * `role === "Agent"` check across the app, must never change), but a few labels read better than
 * their literal value in the UI (e.g. "Agent" shows as "Property Manager", distinct from the newer
 * "Real Estate Agent" role for a sales/buying agent). Every other role's label equals its value. */
export const PROVIDER_ROLE_LABELS: Record<ProviderRole, string> = {
  Agent: "Property Manager",
  Council: "Council Rates",
  Insurer: "Insurance",
  Trade: "Tradie",
  Water: "Water",
  Electricity: "Electricity",
  Gas: "Gas",
  Strata: "Strata",
  Accountant: "Accountant",
  "Mortgage Broker": "Mortgage Broker",
  Conveyancer: "Conveyancer",
  "Quantity Surveyor": "Quantity Surveyor",
  "Pest Control": "Pest Control",
  Cleaning: "Cleaning",
  Gardening: "Gardening",
  "Real Estate Agent": "Real Estate Agent",
  Other: "Other",
};

export type FeeFrequency = "Per Statement" | "Monthly" | "Quarterly" | "Annually";

/** A vendor/contact — council, managing agent, insurer, tradesperson, etc. Portfolio-wide identity
 * only (name, contact details, ABN); per-property management-agreement fee terms live on
 * `ProviderAgreement` instead (see that type) so the same real-world agency can hold different
 * terms at different properties without duplicating its identity row. `propertyId` is kept only
 * because the underlying DB column still exists for legacy rows written before that split — new
 * code must not read or write it; use `ProviderProperty`/`ProviderAgreement` instead. */
export interface Provider {
  id: string;
  created_at?: string;
  /** @deprecated Legacy single-property scoping, predating the provider/agreement split — left on
   * old rows for reference only. New code links a provider to a property via `ProviderProperty`. */
  propertyId?: string;
  /** Which PropertyUnit (dwelling) this contact belongs to — lets one dwelling on a multi-unit
   * property have its own managing agent distinct from the whole property's. Unset means it
   * applies property-wide (the common case, and every contact on a single-dwelling property). */
  unitId?: string;
  name: string;
  role: ProviderRole;
  email?: string;
  phone?: string;
  website?: string;
  abn?: string;
  address?: string;
  notes?: string;
  portalUrl?: string;
  portalUsername?: string;
  /** Free-text hint (e.g. "same as email password"), not the actual secret — see
   * portalPasswordSecretId below for genuine encrypted storage. */
  passwordNote?: string;
  /** Opaque reference into Supabase Vault (supabase/migrations/20260917120000_...) — the actual
   * password is never selected through this column or any normal query; only
   * getProviderPortalPassword's RPC call (src/lib/providerSecrets.ts) can decrypt it, and only for
   * this provider's own owner. */
  portalPasswordSecretId?: string;
  /** The ATO category most often confirmed on bills/expenses from this provider — suggested (not
   * forced) on future bills that resolve to this provider via provider-match.ts, the same way a
   * council's bills are always "Council Rates". */
  defaultCategory?: ExpenseCategory;
}

/** A property a provider is associated with — a lightweight tag, separate from any formal
 * agreement, so a contact that doesn't have (or doesn't need) fee terms on file — a plumber, an
 * insurer, a council — still shows up on that property's Providers tab. Auto-created whenever a
 * `ProviderAgreement` is added for the same (providerId, propertyId) pair, or when the landlord
 * explicitly adds an existing portfolio provider to a property. */
export interface ProviderProperty {
  id: string;
  created_at?: string;
  providerId: string;
  propertyId: string;
}

/** One property's signed Property Management Agreement with one provider — the fee terms and
 * contract file that used to live directly on `Provider`, now scoped per (providerId, propertyId)
 * so the same agency can hold different terms at different properties. Multiple rows can exist for
 * the same pair over time (a renewed agreement); callers pick the most recent by
 * `contractStartDate` when they need "the current one". Only meaningful when the provider's
 * `role === "Agent"`. */
export interface ProviderAgreement {
  id: string;
  created_at?: string;
  providerId: string;
  propertyId: string;
  /** The signed Property Management Agreement file itself, kept alongside the fee terms read off
   * it so a rent statement's agent deductions can be checked against what was actually agreed —
   * the same pairing pattern as every other extracted document in this app (source file + the
   * fields read off it). */
  contractFileName?: string;
  contractFileData?: string;
  /** Ongoing management fee, as a % of rent collected each period. */
  managementFeePercent?: number;
  /** One-off fee when a new tenant is placed — either a flat amount, or expressed as a number of
   * weeks' rent (only one is normally set; if both are, the flat amount wins). */
  lettingFeeAmount?: number;
  lettingFeeWeeksRent?: number;
  /** Flat fee charged alongside the % management fee, separate from it. */
  adminFeeAmount?: number;
  adminFeeFrequency?: FeeFrequency;
  leaseRenewalFeeAmount?: number;
  /** Fee charged per routine/entry/exit inspection, if billed separately. */
  inspectionFeeAmount?: number;
  /** Marketing/advertising fee charged when a property is listed for a new tenant — flat amount,
   * separate from the letting fee itself. */
  advertisingFeeAmount?: number;
  /** One-off fee for preparing a new lease, separate from the letting fee itself. */
  leasePreparationFeeAmount?: number;
  /** Fee for attending/lodging an NCAT (or other tribunal) matter on the owner's behalf — free
   * text rather than a number since these are often quoted as a rate ("$50/hour") rather than a
   * flat amount. */
  ncatFeeAmount?: string;
  /** How many routine inspections per year the agreement commits the agent to — a count, distinct
   * from `inspectionFeeAmount` (the $ charged per inspection, if billed separately). */
  inspectionsPerYear?: number;
  /** Notice period (in days) either side must give to end the agreement, as stated in the
   * agreement's termination clause. */
  noticePeriodDays?: number;
  contractStartDate?: string;
  /** When the agreement is next up for renewal/review, if stated. */
  contractReviewDate?: string;
  contractNotes?: string;
  /** Whether this fee's own stated rate already has GST folded in — when true, the rate is used
   * as-is; when false/unset ("plus GST"), feeVerification.ts's effectiveRate() adds 10%. Per-fee
   * rather than one agreement-wide switch because a single agreement can state some fees as "X%
   * plus GST" and others as "$Y inclusive of GST" — one flag can't represent both without double-
   * or under-counting. */
  managementFeeGstInclusive?: boolean;
  lettingFeeGstInclusive?: boolean;
  adminFeeGstInclusive?: boolean;
  leaseRenewalFeeGstInclusive?: boolean;
  inspectionFeeGstInclusive?: boolean;
  advertisingFeeGstInclusive?: boolean;
  leasePreparationFeeGstInclusive?: boolean;
  ncatFeeGstInclusive?: boolean;
  /** Whether the agent pays this outgoing from rental proceeds on the owner's behalf, per the
   * agreement's terms — distinct from Property's own waterRatesAnnual/landTaxAnnual/
   * councilRatesAnnual, which just record the amounts, not who actually pays them. */
  agentPaysWaterUsage?: boolean;
  agentPaysLandTax?: boolean;
  agentPaysCouncilRates?: boolean;
}

/** A document held against a Provider directory record rather than a specific property — a
 * certificate of currency, trade licence, or similar — badged with the same expiry-soon
 * treatment as InsurancePolicy/ComplianceCertificate. */
export interface ProviderDocument {
  id: string;
  created_at?: string;
  providerId: string;
  docType?: string;
  fileName?: string;
  fileData?: string;
  expiryDate?: string;
}

/** A dashboard reminder row — see supabase/migrations/20261216130000_reminders.sql. Manual
 * reminders are whole rows; an invoice reminder is derived from its TenantInvoice and only gets a
 * row (carrying completed/dismissed) once the landlord acts on it. */
export interface Reminder {
  id: string;
  created_at?: string;
  source: "manual" | "invoice";
  title: string;
  propertyId?: string | null;
  tenantId?: string | null;
  dueDate?: string | null;
  invoiceId?: string | null;
  completed: boolean;
  dismissed: boolean;
}

/** One change the AI Assistant made after the landlord clicked Apply — see
 * supabase/migrations/20261218100000_ai_edit_log.sql and src/lib/aiEdits.ts. */
export interface AiEditLogEntry {
  id: string;
  created_at?: string;
  kind: "update_field" | "recharge_bill_line";
  tableName: string;
  recordId: string;
  field?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  extra?: { invoiceId?: string } | null;
  summary: string;
  reason?: string | null;
  undoneAt?: string | null;
}

/** Common Australian individual-return categories for personal tax paperwork. */
export const PERSONAL_DOCUMENT_CATEGORIES = [
  "Donation / gift receipt",
  "Income statement / payslip",
  "Interest & dividend statement",
  "Private health insurance statement",
  "Income protection insurance",
  "Work-related expense",
  "Self-education",
  "Medical expense",
  "Super contribution",
  "Tax agent / accountant fee",
  "Notice of assessment",
  "Other",
] as const;
export type PersonalDocumentCategory = (typeof PERSONAL_DOCUMENT_CATEGORIES)[number];

/** Personal (non-property) tax paperwork filed against an Entity — see the Entity page's
 * "Tax Documents" section. entityId is null only if its entity was deleted. */
export interface PersonalDocument {
  id: string;
  created_at?: string;
  entityId: string | null;
  category: PersonalDocumentCategory;
  title: string;
  documentDate: string;
  amount?: number | null;
  notes?: string | null;
  fileName?: string | null;
  fileData?: string | null;
}

export type EntityType ="Individual" | "Joint" | "Tenants in Common" | "Trust" | "SMSF" | "Company";

/** One owner's share of an entity — e.g. a Joint entity has two owners with a percent split. */
export interface EntityOwner {
  name: string;
  percent: number;
}

/** An ownership structure a property can be held under — individual name, joint, a trust, an SMSF, etc. */
export interface Entity {
  id: string;
  name: string;
  type: EntityType;
  owners: EntityOwner[];
  notes?: string;
}

/**
 * Every current asset type. Property is the only one with its own full screen set (see
 * PropertyDrawer in portfolio.tsx) — Gold and ETF get the generic Overview/Transactions/
 * Bills/Documents/Notes tabs on the Assets page. Adding a new type later is one more union
 * member plus one small `*_details` extension table — nothing here or in Transactions/Bills/
 * Loans/Documents needs to change.
 */
export type AssetType = "Property" | "Gold" | "ETF";

/**
 * The generic register every asset — of any type — has a row in. For Property, this is a
 * lightweight mirror kept in sync by the store's addProperty/updateProperty/deleteProperty
 * actions; `properties` stays the source of truth for property-specific fields. For Gold/ETF,
 * this row IS the source of truth, alongside its `*_details` extension row.
 */
export interface Asset {
  id: string;
  assetType: AssetType;
  name: string;
  ownerEntityId?: string;
  purchaseDate?: string;
  purchaseCost?: number;
  currentValue: number;
  valuationDate?: string;
  status: "Active" | "Archived" | "Sold";
  tags?: string[];
  notes?: string;
  /** Set only when assetType === "Property" — back-reference to the properties row this mirrors. */
  linkedPropertyId?: string;
}

export interface GoldDetails {
  assetId: string;
  form?: "Bar" | "Coin" | "Other";
  gramsHeld?: number;
  storageLocation?: string;
}

export interface EtfDetails {
  assetId: string;
  ticker?: string;
  exchange?: string;
  unitsHeld?: number;
  avgCostPerUnit?: number;
}

export interface AiConfig {
  enabled: boolean;
  dailyCount: number;
  countDate: string;
  dailyLimit: number;
}

/** A co-landlord or co-tenant beyond the primary one — name plus optional contact details. */
export interface ContactPerson {
  name: string;
  email?: string;
  phone?: string;
}

export interface LandlordProfile {
  fullName: string;
  email: string;
  phone: string;
  notifyEmail: boolean;
  notifySms: boolean;
  /** Co-landlords/owners, reused as the default pool when generating a tenancy agreement. */
  additionalLandlords?: ContactPerson[];
}

export type LeaseTemplateFieldType = "text" | "checkbox" | "radio" | "dropdown";

export interface LeaseTemplateField {
  name: string;
  type: LeaseTemplateFieldType;
  /** Real option strings, for radio/dropdown fields. */
  options?: string[];
}

/**
 * A landlord-uploaded fillable lease agreement PDF (e.g. the official NSW Fair Trading standard
 * form), the last field-inspection result, and the saved mapping from our captured data points
 * to that PDF's actual field names — file-agnostic by design, no field name is ever hardcoded.
 */
export interface LeaseTemplateConfig {
  fileName: string;
  fileData: string;
  uploadedAt: string;
  fields: LeaseTemplateField[];
  /**
   * Most data points map onto a single PDF field (optionally translating our value to that
   * field's real option string via `valueMap`). Some official forms (e.g. NSW's standard
   * tenancy agreement) represent a single logical choice — lease term length, rent frequency,
   * smoke alarm type — as several independent checkboxes rather than one field. For those,
   * `isChoiceGroup: true` repurposes `valueMap` to point each of our values at the *name* of the
   * checkbox to tick for that value (all other checkboxes in the group are simply left
   * unchecked, since filling always starts from the pristine uploaded template).
   */
  mapping: Record<string, { pdfField: string; valueMap?: Record<string, string>; isChoiceGroup?: boolean }>;
}

export type BillType =
  | "Water"
  | "Council Rates"
  | "Land Tax"
  | "Strata"
  | "Insurance"
  | "Electricity"
  | "Gas"
  | "Other";

/** Shape of the extract-bill edge function's response — shared by AddBillDialog and
 * AddTransactionDialog, both of which call this same endpoint for "Upload & extract". */
export interface ExtractBillResult {
  ok?: boolean;
  error?: string;
  vendor?: string;
  amount?: number;
  due_date?: string;
  property_address?: string;
  bpay_biller_code?: string | null;
  bpay_reference?: string | null;
  /** Invoice/receipt/job/account number, distinct from bpay_reference — most tradesperson
   * invoices carry one of these but no BPAY details at all. */
  reference_number?: string | null;
  bill_category?: string;
  expense_category?: string;
  future_instalments?: { due_date: string; amount: number }[];
  line_items?: { description: string; amount: number }[];
  confidence?: number;
}

/** One cost line on a bill — e.g. a council notice broken into rates/waste/environment charges. */
export interface BillLineItem {
  description: string;
  category?: string;
  amount: number;
  gst?: number;
  rechargeToTenant?: boolean;
  tenantId?: string;
  /** Set once a TenantInvoice has actually been created for this item, so re-saving never double-charges. */
  recharged?: boolean;
}

export interface PropertyBill {
  id: string;
  /** Server-set on insert — when this bill was actually added, distinct from its own `dueDate`/
   * `issueDate`. */
  created_at?: string;
  /** Stamped by updateBill on every edit (see store.tsx) — unset means never edited since it was
   * added. Not server/trigger-managed. */
  updatedAt?: string;
  propertyId?: string;
  /** Which Asset this bill belongs to — set for every asset type, propertyId only for Property. */
  assetId?: string;
  /** Which PropertyUnit (dwelling) this bill is directly attributable to — see Expense.unitId.
   * Unset means whole-property shared (the common case: council rates, land tax, insurance). */
  unitId?: string;
  billType: BillType;
  amount: number;
  dueDate: string;
  /** "Partial" means paidAmount is less than amount — the shortfall stays owed on this same
   * instalment (it does not roll forward). An overpayment, by contrast, never leaves this bill
   * "Partial" — the excess is applied to the next unpaid instalment in the same billGroupId
   * instead (see markBillPaid), so this status only ever reflects THIS bill's own amount vs. paidAmount. */
  status: "Unpaid" | "Paid" | "Overdue" | "Partial";
  paidDate?: string;
  /** @deprecated portal login now lives on the Provider record — kept for bills saved before that move. */
  portalUrl?: string;
  /** @deprecated see portalUrl. */
  portalUsername?: string;
  /** @deprecated see portalUrl. */
  passwordNote?: string;
  notes?: string;
  /** If set, marking this bill Paid auto-creates the next cycle N months later. */
  recurrenceMonths?: number;
  /** Shared across every instalment row created from one notice/one Add Bill submission. */
  billGroupId?: string;
  /** e.g. "Instalment 2" — set when this row is one of several sharing a billGroupId. */
  label?: string;
  providerName?: string;
  /** Set when providerName was matched (or manually linked) to a directory Provider — see
   * Expense.providerId. */
  providerId?: string;
  referenceNumber?: string;
  bpayBillerCode?: string;
  bpayReference?: string;
  issueDate?: string;
  periodStart?: string;
  periodEnd?: string;
  lineItems?: BillLineItem[];
  sourceFileName?: string;
  sourceFileData?: string;
  /** Set once this bill is marked Paid and its linked Expense is created — bills no longer get
   * a paired Expense at intake, only at payment time (markBillPaid), regardless of source. */
  linkedExpenseId?: string;
  /** How this bill entered the system — shown as a small badge so a landlord can tell an
   * AI-read bill apart from one they typed in by hand. */
  source?: "Manual" | "Upload" | "Email";
  /** Carried forward from intake (AI-classified atoCategory, or picked in the manual form) so
   * markBillPaid can post the linked Expense with the correct tax treatment instead of guessing.
   * Absent on bills created before this field existed — markBillPaid falls back to "Immediate
   * Deduction" for those. */
  taxCategory?: "Immediate Deduction" | "Capital Works";
  /** The specific ATO category picked at entry time (e.g. "Water Charges", "Capital Improvement")
   * — kept alongside taxCategory the same way Expense.category is, and drives it via
   * expenseCategoryToTaxCategory. Absent on bills saved before this field existed. */
  category?: ExpenseCategory;
  /** Set for bills created via the email/upload pipeline — lets a retried webhook be recognized
   * as already-processed even though (unlike before) no paired Expense exists to check instead. */
  emailMessageId?: string;
  /** Set to "pending" when a Water bill auto-approves (no more forced review just to see the
   * recharge decision) — cleared to "resolved" once the landlord has looked at it via
   * BillDetailDialog. Absent for every other bill type. */
  tenantRebillStatus?: "pending" | "resolved";
  /** How this bill was actually paid — set by the Mark Paid dialog, shown alongside paidDate. */
  paymentMethod?: "Bank Transfer" | "BPAY" | "Direct Debit" | "Credit Card" | "Cash" | "Other";
  /** The amount actually paid, when it differs from `amount` (e.g. a rounding difference, partial
   * payment, or discount) — set by the Mark Paid dialog. The linked Expense is posted at this
   * amount when set, `amount` otherwise. */
  paidAmount?: number;
}

/** Extracted-but-unconfirmed lease details from an inbound rent/lease agreement. */
export interface TenantLeaseProposalPayload {
  name: string;
  email?: string;
  phone?: string;
  rentAmount: number;
  rentFrequency: RentFrequency;
  leaseStart?: string;
  leaseExpiry?: string;
  leaseDuration?: LeaseDuration;
  bondAmount?: number;
  /** Also read from the lease (absent on leases read before these were extracted). */
  petsAllowed?: boolean;
  petsDescription?: string;
  maxOccupants?: number;
  additionalTenants?: ContactPerson[];
  additionalLeaseTerms?: string;
  confidence: number;
}

/** Extracted-but-unconfirmed rent payment transactions from an inbound agent statement. */
export interface RentLedgerProposalPayload {
  tenantName?: string;
  periodStart?: string;
  periodEnd?: string;
  /** tenantName here is per-line, set only on a changeover statement where this specific payment
   * is clearly attributable to a named tenant distinct from the statement's overall tenantName. */
  transactions: { date: string; amount: number; description: string; tenantName?: string }[];
  /** Expense lines on the same statement (e.g. an agent's management fee or a bill paid on the owner's behalf) — staged for review like everything else from this pipeline, never auto-applied.
   * tenantName is per-line, for a statement covering more than one dwelling/tenancy at the property (e.g. a house
   * and a granny flat) — set when this deduction is attributable to one specific tenancy, undefined otherwise. */
  expenseLines?: { vendor: string; amount: number; date: string; description: string; category: string; tenantName?: string }[];
  /** Rent income minus expense lines, for a quick "does this match the stated net-to-owner" sanity check. */
  netToOwner?: number;
  /** Balance the agent holds, carried between statements — when set, netToOwner is expected to
   * equal (income - expenseLines) + openingBalance - closingBalance, not period activity alone. */
  openingBalance?: number;
  closingBalance?: number;
  confidence: number;
}

/**
 * Extracted from a settlement statement, insurance certificate/policy, or strata notice — every
 * field but documentCategory/confidence is optional since one document rarely carries all of
 * them. The review card lets the landlord pick which fields to actually apply to the property.
 */
export interface PropertyDetailProposalPayload {
  documentCategory: string;
  purchaseDate?: string;
  purchasePrice?: number;
  stampDuty?: number;
  deposit?: number;
  ownerName?: string;
  ownershipType?: string;
  insurerName?: string;
  insurancePolicyNumber?: string;
  insurancePremium?: number;
  insuranceRenewalDate?: string;
  insuranceSumInsured?: number;
  strataLevyAmount?: number;
  strataLevyFrequency?: "Quarterly" | "Annually";
  smokeAlarmCheckDueDate?: string;
  poolSafetyCertExpiry?: string;
  electricalSafetyCertExpiry?: string;
  gasSafetyCertExpiry?: string;
  /** Settlement-adjustment line items from a PEXA record/Statement of Adjustments (council/water
   * rate adjustments, registration fees) — reviewed as a checklist, each becomes a Capital Works
   * expense against the property rather than a flat field, since there can be several. */
  settlementAdjustments?: { description: string; amount: number }[];
  confidence: number;
}

/** Extracted-but-unconfirmed line items from a forwarded quantity surveyor's depreciation schedule. */
export interface DepreciationReportProposalPayload {
  quantitySurveyor?: string;
  reportReference?: string;
  reportDate?: string;
  effectiveFrom?: string;
  items: { description: string; division: "Div 40" | "Div 43"; cost: number; lifeYears?: number; annualClaims?: number[] }[];
  confidence: number;
}

/** A document Gemini couldn't classify into any known type — staged so it's never silently dropped. */
export interface UnclassifiedProposalPayload {
  documentCategory: string;
  confidence: number;
}

/** Extracted from an initial loan/mortgage document — a new Loan, staged for confirmation. */
export interface LoanDocumentProposalPayload {
  lenderName: string;
  loanAmount?: number;
  interestRate?: number;
  monthlyRepayment?: number;
  startDate?: string;
  maturityDate?: string;
  nextRepaymentDate?: string;
  productType?: string;
  bsb?: string;
  accountNumber?: string;
  hasOffsetAccount?: boolean;
  confidence: number;
}

/** One repayment event within a loan statement — a statement covering several months (e.g. a
 * quarterly or half-yearly mortgage statement) breaks out each month's own interest/principal
 * split under its own actual date, rather than one lump sum for the whole statement period. */
export interface LoanStatementLineItem {
  /** YYYY-MM-DD — the actual date this interest/repayment was charged, not the statement's
   * print date. Interest is posted to Expenses against this date. */
  date: string;
  /** The literal label printed against this line on the statement (e.g. "Direct Debit
   * Repayment", "Interest Charged") — lets the per-loan Compiled Bank Feed show an actual
   * statement line rather than a bucket of figures. Absent on a proposal staged before this
   * field existed, or when the statement itself has no description column. */
  description?: string;
  /** "debit" = this line increased the balance owed (interest, a fee); "credit" = it reduced it
   * (a repayment, an extra payment). Absent on older proposals — the Compiled Bank Feed falls
   * back to inferring it from which of the amount fields below is set. */
  direction?: "debit" | "credit";
  interestCharged?: number;
  /** Reduces Loan.totalBalance only — never posted as an Expense/cashflow entry itself. */
  principalPaid?: number;
  /** The full amount debited this period (interest + principal) — informational per-line total,
   * distinct from Loan.monthlyEmi (the going-forward fixed instalment amount used by Forecasts). */
  repaymentAmount?: number;
  /** The loan's outstanding balance immediately after this line item, when stated. */
  balanceAfter?: number;
}

/** Extracted from an ongoing loan statement — matched against an existing Loan to update, not
 * create. lineItems holds the actual per-period breakdown (see LoanStatementLineItem); the
 * aggregate fields below are the sum/latest across those lines, kept for older proposals and for
 * the card's summary badges. */
export interface LoanStatementProposalPayload {
  lenderName: string;
  periodStart?: string;
  periodEnd?: string;
  lineItems?: LoanStatementLineItem[];
  /** Sum of lineItems[].interestCharged, or the statement's own stated total when no breakdown
   * was extractable. */
  interestCharged?: number;
  repaymentsMade?: number;
  closingBalance?: number;
  /** The portion of repaymentsMade that reduced principal this period, when the statement
   * breaks it out separately from interestCharged. */
  principalPaid?: number;
  /** The fixed repayment amount due each period, when stated — applied to Loan.monthlyEmi, which
   * is what Forecasts reads to project cashflow (see src/routes/forecasts.tsx). */
  emiAmountDue?: number;
  /** YYYY-MM-DD — the next scheduled repayment date, when stated — applied to
   * Loan.nextRepaymentDate/dueDayOfMonth. */
  nextEmiDueDate?: string;
  /** Last 4 digits of the loan/account number printed on the statement — applied to
   * Loan.accountNumber. */
  accountNumberLast4?: string;
  confidence: number;
}

/** A general bank statement (not an agent rent statement) — every line reviewed individually since
 * a personal account can mix multiple properties, or entirely unrelated spending. */
export interface BankStatementProposalPayload {
  bankName?: string;
  /** The account's own name/nickname as printed, distinct from bankName (the institution) —
   * used only to prefill a new BankAccount's name if the landlord creates one from this
   * statement, since this proposal type isn't matched to an existing account by name. */
  accountName?: string;
  bsb?: string;
  accountNumber?: string;
  periodStart?: string;
  periodEnd?: string;
  transactions: {
    date: string;
    description: string;
    amount: number;
    direction: "in" | "out";
    /** Set when this line's description matched an existing Provider directory record. */
    providerId?: string;
    /** Set instead of providerId when no directory match was found, so the review UI can still
     * show a suggested vendor name (usually the cleaned-up description) for this line. */
    suggestedProviderName?: string;
  }[];
  confidence: number;
}

/** A Contract of Sale (on disposal) or settlement statement on sale — marks the property Sold. */
export interface PropertySaleProposalPayload {
  saleDate?: string;
  salePrice?: number;
  sellingCosts?: number;
  buyerName?: string;
  confidence: number;
}

/** A bill flagged by guardrails (duplicate/price-spike/low-confidence/unmatched property, or any
 * Water bill — see reviewReason) instead of posting straight to expenses. Mirrors ParsedBillFields
 * minus vendor/property_address, which live on the shared envelope (providerName/rawPropertyAddress). */
export interface BillProposalPayload {
  amount: number;
  dueDate: string;
  bpayBillerCode?: string;
  bpayReference?: string;
  referenceNumber?: string;
  atoCategory: "Immediate Deduction" | "Capital Works";
  billCategory: BillType;
  futureInstalments?: { dueDate: string; amount: number }[];
  lineItems: BillLineItem[];
  vendorEmail?: string;
  vendorPhone?: string;
  vendorWebsite?: string;
  vendorAbn?: string;
  vendorAddress?: string;
  /** Set when the extracted vendor matched an existing Provider directory record — see
   * provider-match.ts. Resolving to an existing provider happens on both the approved and staged
   * paths; only auto-approved bills may CREATE a brand-new provider row. */
  providerId?: string;
  /** Prefilled from the matched provider's defaultCategory when the bill's own extraction didn't
   * confidently determine one. */
  category?: ExpenseCategory;
  confidence: number;
}

/** A manually-entered one-off transaction flagged by the same duplicate/price-spike guardrails
 * bills use, checked client-side against state.expenses at save time. Mirrors the fields
 * AddTransactionDialog collects. */
export interface ExpenseProposalPayload {
  itemName: string;
  cost: number;
  date: string;
  taxCategory: "Immediate Deduction" | "Capital Works";
  hasWarranty?: boolean;
  warrantyExpiry?: string;
  rechargeToTenant?: boolean;
  tenantId?: string;
}

export interface AiIntakeProposal {
  id: string;
  /** Client-only, never persisted: bumped by the store's markProposalApplied each time this
   * proposal is applied, including a re-apply of an already-"applied" one (whose status doesn't
   * change) — what ProposalReviewDialog watches to close itself after a confirm. */
  appliedAt?: number;
  /** Server-set on insert — when this document was received, used for the Documents archive. */
  created_at?: string;
  kind:
    | "bill"
    | "expense"
    | "tenant_lease"
    | "rent_ledger"
    | "property_detail"
    | "depreciation_report"
    | "unclassified"
    | "loan_document"
    | "loan_statement"
    | "bank_statement"
    | "property_sale"
    | "agency_agreement";
  status: "pending" | "applied" | "dismissed";
  propertyId?: string;
  matchedTenantId?: string;
  /** loan_statement only — set when exactly one loan on the matched property shares the extracted lender name. */
  matchedLoanId?: string;
  /** bank_statement only — set when this upload was made via the "Upload statement" button on one
   * specific BankAccount, so that account's own Statement files/Compiled feed can filter to just
   * its own proposals instead of showing every bank_statement upload across the portfolio.
   * Undefined for one forwarded by email (nothing to pre-target it at) or uploaded generically. */
  bankAccountId?: string;
  rawPropertyAddress?: string;
  sourceSubject?: string;
  emailMessageId?: string;
  sourceFileName?: string;
  sourceFileData?: string;
  sourceEmailBody?: string;
  /** Common header fields shown across every kind — populated where realistically extractable/known;
   * "—" in the UI when absent. See DocumentReviewCard. */
  documentDate?: string;
  providerName?: string;
  addressedTo?: string;
  payload:
    | BillProposalPayload
    | ExpenseProposalPayload
    | TenantLeaseProposalPayload
    | RentLedgerProposalPayload
    | PropertyDetailProposalPayload
    | DepreciationReportProposalPayload
    | UnclassifiedProposalPayload
    | LoanDocumentProposalPayload
    | LoanStatementProposalPayload
    | BankStatementProposalPayload
    | PropertySaleProposalPayload
    | AgencyAgreementProposalPayload;
  reviewReason?: string | null;
}

/** Extracted terms from a signed Property Management Agreement (PMA), staged for review before
 * being applied onto the property's Agent Provider record — same shape as ProviderDialog's own
 * "Upload & extract" fields (src/components/PropertyShared.tsx), just arriving via the inbox or
 * a direct document upload instead. */
export interface AgencyAgreementProposalPayload {
  agencyName?: string;
  managementFeePercent?: number;
  managementFeeGstInclusive?: boolean;
  lettingFeeAmount?: number;
  lettingFeeWeeksRent?: number;
  lettingFeeGstInclusive?: boolean;
  adminFeeAmount?: number;
  adminFeeFrequency?: FeeFrequency;
  adminFeeGstInclusive?: boolean;
  leaseRenewalFeeAmount?: number;
  leaseRenewalFeeGstInclusive?: boolean;
  inspectionFeeAmount?: number;
  inspectionFeeGstInclusive?: boolean;
  advertisingFeeAmount?: number;
  advertisingFeeGstInclusive?: boolean;
  leasePreparationFeeAmount?: number;
  leasePreparationFeeGstInclusive?: boolean;
  ncatFeeAmount?: string;
  ncatFeeGstInclusive?: boolean;
  inspectionsPerYear?: number;
  agentPaysWaterUsage?: boolean;
  agentPaysLandTax?: boolean;
  agentPaysCouncilRates?: boolean;
  noticePeriodDays?: number;
  contractStartDate?: string;
  contractReviewDate?: string;
  confidence: number;
}

/** One past EOFY report generation, kept for quick reference — not the report itself, just a pointer to when/what. */
export interface ReportHistoryEntry {
  fy: string;
  scopeLabel: string;
  generatedAt: string;
}

/** A trail of every email the forwarding inbox has ever received, written server-side by
 * parse-inbound-bill/index.ts regardless of outcome — unlike AiIntakeProposal, which only gets a
 * row when classification/extraction actually succeeds. Lets a landlord see a bill they forwarded
 * that silently failed to parse, not just the ones that made it through. */
export interface EmailInboxLogEntry {
  id: string;
  created_at?: string;
  emailId?: string;
  /** Distinguishes which attachment this row is for, when an email carried more than one — each
   * gets its own row now instead of only the single "most likely" attachment being processed and
   * the rest silently ignored. A fixed sentinel (not the attachment's real id) for a text-only
   * email with no attachment, so the (emailId, attachmentId) uniqueness still dedupes webhook
   * retries for that case the same way a single emailId column used to. */
  attachmentId?: string;
  fromAddress?: string;
  subject?: string;
  hasAttachment: boolean;
  attachmentFileName?: string;
  status: "processed" | "staged" | "skipped" | "failed";
  documentType?: string;
  proposalId?: string;
  billId?: string;
  errorMessage?: string;
}

export interface AppState {
  properties: Property[];
  tenants: Tenant[];
  providers: Provider[];
  providerAgreements: ProviderAgreement[];
  providerProperties: ProviderProperty[];
  entities: Entity[];
  assets: Asset[];
  goldDetails: GoldDetails[];
  etfDetails: EtfDetails[];
  depreciationItems: DepreciationItem[];
  valuationSnapshots: ValuationSnapshot[];
  loanBalanceSnapshots: LoanBalanceSnapshot[];
  loanStatements: LoanStatement[];
  buffers: CashBuffer[];
  bankAccounts: BankAccount[];
  ledger: LedgerEntry[];
  invoices: TenantInvoice[];
  loans: Loan[];
  expenses: Expense[];
  inspections: Inspection[];
  rentChanges: RentChange[];
  leaseHistory: LeaseHistory[];
  maintenanceRequests: MaintenanceRequest[];
  insurancePolicies: InsurancePolicy[];
  maintenanceItems: MaintenanceItem[];
  complianceCertificates: ComplianceCertificate[];
  propertyNotes: PropertyNote[];
  providerDocuments: ProviderDocument[];
  personalDocuments: PersonalDocument[];
  reminders: Reminder[];
  aiEditLog: AiEditLogEntry[];
  aiConfig: AiConfig;
  landlordProfile: LandlordProfile;
  bills: PropertyBill[];
  aiProposals: AiIntakeProposal[];
  emailInboxLog: EmailInboxLogEntry[];
  leaseTemplate: LeaseTemplateConfig | null;
  /** The official Tenant Information Statement PDF, appended after the filled agreement on generation. */
  tenantInfoStatement: { fileName: string; fileData: string; uploadedAt: string } | null;
  reportHistory: ReportHistoryEntry[];
}

export type InsuranceCoverType = "Landlord" | "Building" | "Contents" | "Public Liability" | "Strata" | "Professional Indemnity";
export type InsuranceDocumentType = "Policy Schedule / Renewal" | "Certificate of Currency" | "Product Disclosure / Supporting Document";

/** One insurance policy on a property — a property can hold more than one at once (e.g. landlord
 * insurance + a separate strata policy), and a renewal replaces a prior one rather than editing it
 * in place, so the history of premiums/cover over time is kept. */
export interface InsurancePolicy {
  id: string;
  created_at?: string;
  propertyId: string;
  unitId?: string;
  insurer: string;
  coverTypes: InsuranceCoverType[];
  policyNumber?: string;
  coverStart?: string;
  coverEnd?: string;
  premium?: number;
  premiumFrequency?: "Annual" | "Monthly" | "Quarterly";
  sumInsured?: number;
  excess?: number;
  coverageSummary?: string;
  documentType?: InsuranceDocumentType;
  /** The prior policy this one renews/replaces, if any — lets the renewal chain for one policy be followed back through time. */
  replacesPolicyId?: string;
  isSeparatePolicy?: boolean;
  fileName?: string;
  fileData?: string;
}

export type MaintenanceItemType = "Repair" | "Major Work";
export type MaintenancePriority = "Low" | "Normal" | "High" | "Urgent";
export type MaintenanceProjectType = "Renovation" | "Major Works" | "New Build" | "Granny Flat" | "Repair Project" | "Other";
export type MaintenanceStatus = "New" | "Scheduled" | "In Progress" | "Completed" | "On Hold" | "Cancelled";

/** A landlord-tracked job on a property — either a small Repair (a single trade visit) or a
 * Major Work (a multi-stage project with its own budget/schedule). Distinct from
 * MaintenanceRequest, which is the tenant/public-facing intake form; this is the landlord's own
 * work tracker, created directly rather than converted from a submitted request. */
export interface MaintenanceItem {
  id: string;
  created_at?: string;
  propertyId: string;
  unitId?: string;
  itemType: MaintenanceItemType;
  title: string;
  description?: string;
  /** Repair only. */
  priority?: MaintenancePriority;
  tradeCategory?: string;
  /** Major Work only. */
  projectType?: MaintenanceProjectType;
  status: MaintenanceStatus;
  scheduledDate?: string;
  startDate?: string;
  completedDate?: string;
  /** Repair: the actual/out-of-pocket cost. Major Work: use `budget` instead. */
  cost?: number;
  /** Major Work: the estimated cost/budget. */
  budget?: number;
  progressNotes?: string;
  contractorName?: string;
  contractorEmail?: string;
  contractorPhone?: string;
  /** Optional link to a Provider directory record for this job's tradesperson/contractor —
   * additive alongside the free-text contractorName, which stays the primary field. */
  providerId?: string;
  photos: { name: string; data: string }[];
  sourceFileName?: string;
  sourceFileData?: string;
}

export const COMPLIANCE_CERT_TYPES = [
  "Smoke Alarm",
  "Electrical Safety (RCD)",
  "Gas Safety",
  "Pool Safety / Barrier",
  "Energy Efficiency",
  "Asbestos",
  "Termite",
  "Building Compliance",
  "Fire Safety",
  "Lift Certification",
  "Backflow Prevention",
  "Essential Services",
] as const;
export type ComplianceCertType = (typeof COMPLIANCE_CERT_TYPES)[number];

/** One compliance certificate/inspection result on a property — a property accumulates one row
 * per check performed over time (this year's smoke alarm check, last year's), rather than a
 * single "next due date" field per cert type. */
export interface ComplianceCertificate {
  id: string;
  created_at?: string;
  propertyId: string;
  certType: ComplianceCertType | string;
  issuer?: string;
  referenceNumber?: string;
  notes?: string;
  issueDate?: string;
  expiryDate?: string;
  fileName?: string;
  fileData?: string;
}

/** A free-form note against a property — reminders, context, decisions — with light structure
 * (category/tags/reminder date) so a long-running property builds up a searchable history. */
export interface PropertyNote {
  id: string;
  created_at?: string;
  propertyId: string;
  unitId?: string;
  title: string;
  category?: string;
  tags: string[];
  reminderDate?: string;
  content?: string;
  attachments: { name: string; data: string }[];
}

export const INSPECTION_TEMPLATES: Record<Inspection["type"], string[]> = {
  Entry: [
    "Front door & locks",
    "Kitchen appliances",
    "Bathroom fixtures",
    "Walls & paint",
    "Floors & carpet",
    "Windows & screens",
    "Smoke alarms",
    "Yard / external",
  ],
  Routine: ["Kitchen", "Bathroom", "Walls", "Floors", "Smoke alarms", "General cleanliness"],
  Exit: [
    "Front door & locks",
    "Kitchen (clean)",
    "Bathroom (clean)",
    "Walls (damage)",
    "Floors & carpet (clean)",
    "Windows & screens",
    "Smoke alarms",
    "Keys returned",
    "Yard / external",
  ],
};

export const DEFAULT_INSPECTION_ROOMS: Record<Inspection["type"], ChecklistRoom[]> = {
  Entry: [
    { name: "Entry / Exterior", items: [{ label: "Front door & locks" }, { label: "Yard / external" }] },
    { name: "Kitchen", items: [{ label: "Appliances" }, { label: "Cabinets & bench" }] },
    { name: "Bathroom", items: [{ label: "Fixtures" }, { label: "Tiles & grout" }] },
    {
      name: "Living areas",
      items: [
        { label: "Walls & paint" },
        { label: "Floors & carpet" },
        { label: "Windows & screens" },
        { label: "Smoke alarms" },
      ],
    },
  ],
  Routine: [
    { name: "Kitchen", items: [{ label: "Cleanliness" }, { label: "Appliances working" }] },
    { name: "Bathroom", items: [{ label: "Cleanliness" }, { label: "Leaks / mould" }] },
    { name: "Living areas", items: [{ label: "Walls" }, { label: "Floors" }, { label: "Smoke alarms" }] },
  ],
  Exit: [
    {
      name: "Entry / Exterior",
      items: [{ label: "Front door & locks" }, { label: "Yard / external" }, { label: "Keys returned" }],
    },
    { name: "Kitchen", items: [{ label: "Cleanliness" }, { label: "Appliances" }] },
    { name: "Bathroom", items: [{ label: "Cleanliness" }] },
    {
      name: "Living areas",
      items: [{ label: "Walls (damage)" }, { label: "Floors & carpet" }, { label: "Smoke alarms" }],
    },
  ],
};
