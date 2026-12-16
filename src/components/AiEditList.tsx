import { useState } from "react";
import { Check, History, Mail, PencilLine, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useStore } from "@/lib/store";
import { applyEdit, resolveEdit, undoEdit, type EditActions, type RawEdit } from "@/lib/aiEdits";

const show = (v: unknown) => {
  if (v === undefined || v === null || v === "") return "(empty)";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return v.toLocaleString("en-AU", { maximumFractionDigits: 2 });
  return String(v);
};

function useEditActions(): EditActions {
  const s = useStore();
  return {
    updateBill: s.updateBill,
    updateExpense: s.updateExpense,
    updateReminder: s.updateReminder,
    updateTenant: s.updateTenant,
    updateProposal: s.updateProposal,
    addInvoice: s.addInvoice,
    deleteInvoice: s.deleteInvoice,
    addAiEditLog: s.addAiEditLog,
    updateAiEditLog: s.updateAiEditLog,
  };
}

/**
 * The AI's suggested changes, one card each: what record, before → after, why — with Apply and
 * Skip. Nothing changes until Apply is clicked, and there's deliberately no "apply all".
 */
export function AiEditList({ edits }: { edits: RawEdit[] }) {
  const { state } = useStore();
  const actions = useEditActions();
  const [done, setDone] = useState<Record<string, "applied" | "skipped">>({});

  return (
    <div className="w-full max-w-[85%] space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <PencilLine className="h-3.5 w-3.5" /> Suggested change{edits.length === 1 ? "" : "s"} — nothing changes until you click Apply
      </div>
      {edits.map((raw) => {
        const r = resolveEdit(state, raw);
        const status = done[raw.editId];
        return (
          <div key={raw.editId} className={`rounded-lg border p-2.5 text-xs ${status ? "opacity-70" : ""}`}>
            <div className="font-medium">{raw.summary}</div>
            {r.ok ? (
              <>
                <div className="mt-1 text-muted-foreground">{r.recordLabel}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground">{r.fieldLabel}:</span>
                  <span className="rounded bg-destructive/10 px-1 line-through decoration-destructive/60">{show(r.before)}</span>
                  <span>→</span>
                  <span className="rounded bg-emerald-100 px-1 font-medium text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                    {show(r.after)}
                  </span>
                </div>
                {raw.reason && <div className="mt-1 italic text-muted-foreground">{raw.reason}</div>}
                {r.fromEmail && (
                  <div className="mt-1 flex items-center gap-1 rounded bg-amber-50 px-1.5 py-1 text-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                    <Mail className="h-3 w-3 shrink-0" /> Based on a document that arrived by email — check it against the
                    document before applying.
                  </div>
                )}
              </>
            ) : (
              <div className="mt-1 text-destructive">Can't apply this: {r.why}.</div>
            )}
            <div className="mt-2 flex items-center gap-2">
              {status === "applied" ? (
                <span className="flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5" /> Applied — undo it from the AI change log
                </span>
              ) : status === "skipped" ? (
                <span className="text-muted-foreground">Skipped</span>
              ) : (
                <>
                  <Button
                    size="sm"
                    className="h-7 gap-1 text-xs"
                    disabled={!r.ok}
                    onClick={() => {
                      const res = applyEdit(state, actions, raw);
                      if (!res.ok) return toast.error(`Couldn't apply: ${res.why}`);
                      setDone((d) => ({ ...d, [raw.editId]: "applied" }));
                      toast.success("Change applied — it's in the AI change log if you need to undo it");
                    }}
                  >
                    <Check className="h-3.5 w-3.5" /> Apply
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 text-xs"
                    onClick={() => setDone((d) => ({ ...d, [raw.editId]: "skipped" }))}
                  >
                    <X className="h-3.5 w-3.5" /> Skip
                  </Button>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Every change the AI made (each one approved), newest first, with Undo. */
export function AiChangeLogButton() {
  const { state } = useStore();
  const actions = useEditActions();
  const log = state.aiEditLog ?? [];
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1">
          <History className="h-4 w-4" /> AI change log{log.length ? ` (${log.length})` : ""}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>AI change log</DialogTitle>
          <DialogDescription>
            Every change the AI Assistant has made — each one approved by you. Undo puts the old value back, as long as
            the record hasn't been changed again since.
          </DialogDescription>
        </DialogHeader>
        {log.length === 0 ? (
          <p className="text-sm text-muted-foreground">No AI changes yet.</p>
        ) : (
          <div className="space-y-2">
            {[...log]
              .sort((a, b) => ((a.created_at ?? "") < (b.created_at ?? "") ? 1 : -1))
              .map((e) => (
                <div key={e.id} className="rounded border p-2 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium">{e.summary}</div>
                      <div className="text-muted-foreground">
                        {e.created_at ? new Date(e.created_at).toLocaleString("en-AU") : ""}
                        {e.kind === "update_field" && e.field ? ` · ${e.field}: ${show(e.oldValue)} → ${show(e.newValue)}` : ""}
                        {e.kind === "recharge_bill_line" ? " · tenant invoice created" : ""}
                      </div>
                    </div>
                    {e.undoneAt ? (
                      <span className="shrink-0 text-muted-foreground">Undone</span>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 shrink-0 gap-1 text-xs"
                        onClick={() => {
                          const res = undoEdit(state, actions, e);
                          if (res.ok) toast.success("Change undone");
                          else toast.error(`Can't undo: ${res.why}`);
                        }}
                      >
                        <Undo2 className="h-3.5 w-3.5" /> Undo
                      </Button>
                    )}
                  </div>
                </div>
              ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
