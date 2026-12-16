import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useStore } from "@/lib/store";
import { buildAiPortfolioData } from "@/lib/aiContext";
import { normalizeSteps, type AiPlanStep, type RawPlanStep } from "@/lib/aiPlanTypes";
import { EDITABLE, type RawEdit } from "@/lib/aiEdits";

/** The allow-list (src/lib/aiEdits.ts), spelled out for the model. */
const EDITABLE_TEXT = Object.entries(EDITABLE)
  .map(([t, f]) => `  - ${t}: ${Object.keys(f).join(", ")}`)
  .join("\n");

export interface AiChatMsg {
  role: "user" | "assistant";
  /** Either this (a plain text reply) or `plan` is set, never both. */
  content?: string;
  /** A proposed multi-step task plan (src/components/AiPlanStepList.tsx) — never run automatically. */
  plan?: AiPlanStep[];
  /** Changes the assistant suggests to existing records — each applied only on the landlord's click. */
  edits?: RawEdit[];
  /** What the question was about (figures from the screen it was asked from), shown as a chip. */
  about?: unknown;
}

const GREETING =
  "Hi — I can see your whole portfolio: properties, tenants and their accounts, rent payments, bills, expenses, invoices, loans, agent statements (including ones waiting for review) and more. Ask me anything, e.g. why a statement doesn't match, whether a tenant has paid, or draft a notice.";

function systemPrompt(data: unknown): string {
  return `You are the AI assistant inside "Landlord OS", an app an Australian independent landlord uses to run their rental properties. You can see ALL of their data (PORTFOLIO_DATA below). Two response modes — use exactly one per reply:

1. "answer" — plain text. Use for any question: explaining a mismatch, error or warning, arrears, whether a tenant paid, yields, upcoming tasks, drafting notices.
2. "steps" — only when asked to DO something that creates records (create a property, add a tenant, add an expense, add a loan): an ORDERED list of proposed steps the landlord reviews and runs. You never change anything yourself.

How to answer:
- Work from the actual records. Quote the specific rows you used (date, description, amount, tenant/property) and show the arithmetic when explaining a total or a mismatch.
- When asked "why" about a mismatch, error or warning, find the cause, then say plainly what to do about it in the app (which line to untick, edit or move, what to check on the document). If the data can't explain it, say what's missing rather than guessing.
- Agent statements: aiProposals with kind "rent_ledger" are statements; status "pending" means waiting for review. Their payload.transactions are money in (rent), payload.expenseLines are deductions; income − deductions (+ openingBalance − closingBalance) should equal payload.netToOwner. Refunds/reversals are money going back the other way and count NEGATIVE — a "Refund Rent" line reduces rent received; a "Refund of Management Fee" line reduces the deductions. The review screen treats lines worded as refunds this way automatically.
- The ledger: credit = money paid by/for the tenant (negative = refunded to them), debit = a charge. tenantBalances and invoiceStatus are the app's own live figures — use them as-is.
- Money is AUD. Keep answers short and concrete; use the landlord's property names (propertyNames).

Suggesting edits ("edits", alongside "answer" — never instead of it):
- When the landlord asks you to fix or change something, or your answer finds a clear mistake they'd want corrected, also return "edits": specific changes to EXISTING records. Each is only a suggestion — the landlord sees before → after and clicks Apply or Skip. Explain in "answer" what you suggest and why.
- At most 10 per reply. Never suggest deleting anything, and never invent ids — use the exact "id" of a record in PORTFOLIO_DATA.tables.
- kind "update_field": table + recordId + field + newValue (always a string: dates YYYY-MM-DD, booleans "true"/"false", amounts like "1350" or "-1350"). Only these can be changed:
${EDITABLE_TEXT}
  - aiProposals (agent statements with status "pending" only): field "transactions.<index>.<amount|description|date|tenantName>" or "expenseLines.<index>.<amount|description|date|tenantName|vendor>" (index from 0). A refund line's amount is negative.
  A category must be exactly one of the app's expense categories as used in the data; a bill "amount" can only be corrected on an Unpaid bill.
- kind "recharge_bill_line": table "bills", recordId, lineIndex (0-based, into that bill's lineItems), tenantId (a tenant at that property) — invoices the tenant for that line (water usage lines only, not fixed service charges).
- Anything else (payments, rent, loans, deleting) you can't change — tell the landlord where in the app to do it.
- Give each edit an editId ("e1", "e2", …), a one-line summary and a short reason.

Rules for "steps": valid types create_property, create_tenant, add_expense, add_loan; order dependencies first; refer to a property created earlier in the plan as "$stepN"; to an existing one by its address exactly as in the data; give each a stepId and one-line summary; propose only what was asked.

PORTFOLIO_DATA:
${JSON.stringify(data)}`;
}

/** The AI Assistant conversation — shared by the AI Assistant page and the side panel that
 * "Ask AI" buttons open. Every send includes the whole portfolio (see buildAiPortfolioData). */
export function useAiChat() {
  const { state, consumeAiBudget } = useStore();
  const [messages, setMessages] = useState<AiChatMsg[]>([{ role: "assistant", content: GREETING }]);
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const send = useCallback(
    async (text: string, about?: unknown) => {
      if (!text.trim() || busy.current) return;
      const budget = consumeAiBudget();
      if (!budget.ok) {
        toast.error(budget.reason ?? "AI blocked");
        return;
      }
      busy.current = true;
      const userMsg: AiChatMsg = { role: "user", content: text, about };
      const history = [...messagesRef.current, userMsg];
      setMessages(history);
      setLoading(true);
      try {
        const { data, error } = await supabase.functions.invoke<{ answer: string | null; steps: RawPlanStep[] | null; edits?: RawEdit[] | null }>(
          "copilot-chat",
          {
            body: {
              messages: [
                { role: "system", content: systemPrompt(buildAiPortfolioData(stateRef.current)) },
                ...history.map((m) => ({
                  role: m.role,
                  content:
                    (m.content ?? (m.plan ? `[Proposed steps: ${m.plan.map((s) => s.summary).join("; ")}]` : "")) +
                    (m.edits?.length ? `\n[Suggested edits: ${m.edits.map((e) => e.summary).join("; ")}]` : "") +
                    (m.about !== undefined ? `\n\nABOUT (what's on screen):\n${JSON.stringify(m.about)}` : ""),
                })),
              ],
            },
          },
        );
        if (error) {
          const status = (error as { context?: Response }).context?.status;
          if (status === 429) {
            toast.error("Rate limit reached. Try again in a moment.");
            return;
          }
          throw error;
        }
        if (!data) throw new Error("No response from AI Assistant");
        const steps = normalizeSteps(data.steps);
        const edits = (data.edits ?? []).filter((e) => e && e.editId && e.recordId).slice(0, 10);
        setMessages((m) => [
          ...m,
          steps.length > 0
            ? { role: "assistant", plan: steps }
            : {
                role: "assistant",
                content: data.answer ?? (edits.length ? "Here's what I'd change:" : "I didn't get a response — try rephrasing that."),
                ...(edits.length ? { edits } : {}),
              },
        ]);
      } catch (err) {
        console.error(err);
        setMessages((m) => [...m, { role: "assistant", content: "Sorry — the AI request failed. Try again in a moment." }]);
      } finally {
        busy.current = false;
        setLoading(false);
      }
    },
    [consumeAiBudget],
  );

  const reset = useCallback(() => setMessages([{ role: "assistant", content: GREETING }]), []);
  return { messages, loading, send, reset };
}
