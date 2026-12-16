import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useStore } from "@/lib/store";
import { buildAiPortfolioData } from "@/lib/aiContext";
import { normalizeSteps, type AiPlanStep, type RawPlanStep } from "@/lib/aiPlanTypes";

export interface AiChatMsg {
  role: "user" | "assistant";
  /** Either this (a plain text reply) or `plan` is set, never both. */
  content?: string;
  /** A proposed multi-step task plan (src/components/AiPlanStepList.tsx) — never run automatically. */
  plan?: AiPlanStep[];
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
        const { data, error } = await supabase.functions.invoke<{ answer: string | null; steps: RawPlanStep[] | null }>(
          "copilot-chat",
          {
            body: {
              messages: [
                { role: "system", content: systemPrompt(buildAiPortfolioData(stateRef.current)) },
                ...history.map((m) => ({
                  role: m.role,
                  content:
                    (m.content ?? (m.plan ? `[Proposed steps: ${m.plan.map((s) => s.summary).join("; ")}]` : "")) +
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
        setMessages((m) => [
          ...m,
          steps.length > 0
            ? { role: "assistant", plan: steps }
            : { role: "assistant", content: data.answer ?? "I didn't get a response — try rephrasing that." },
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
