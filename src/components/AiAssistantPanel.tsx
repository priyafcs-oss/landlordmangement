import { useEffect, useRef, useState } from "react";
import { Bot, RotateCcw, Send, Sparkles, User } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AiPlanStepList } from "@/components/AiPlanStepList";
import { AiChangeLogButton, AiEditList } from "@/components/AiEditList";
import { askAi, onAskAi } from "@/lib/askAi";
import { useAiChat, type AiChatMsg } from "@/lib/useAiChat";

/** The chat itself — messages, "Thinking…", input. Used by the AI Assistant page and the panel. */
export function AiChatView({ chat, placeholder }: { chat: ReturnType<typeof useAiChat>; placeholder?: string }) {
  const { messages, loading, send } = chat;
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, loading]);
  const submit = () => {
    if (!input.trim() || loading) return;
    void send(input);
    setInput("");
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto pr-1">
        {messages.map((m, i) => (
          <ChatBubble key={i} m={m} />
        ))}
        {loading && (
          <div className="flex gap-3">
            <div className="grid h-8 w-8 place-items-center rounded-full bg-muted">
              <Bot className="h-4 w-4" />
            </div>
            <div className="rounded-2xl bg-muted px-4 py-2 text-sm text-muted-foreground">Looking through your data…</div>
          </div>
        )}
      </div>
      <div className="flex gap-2 border-t pt-3">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder ?? "Ask about your portfolio…"}
          className="max-h-[120px] min-h-[44px] resize-none"
        />
        <Button onClick={submit} disabled={loading || !input.trim()} aria-label="Send">
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function ChatBubble({ m }: { m: AiChatMsg }) {
  const user = m.role === "user";
  return (
    <div className={"flex gap-3 " + (user ? "flex-row-reverse" : "")}>
      <div
        className={
          "grid h-8 w-8 shrink-0 place-items-center rounded-full " + (user ? "bg-primary text-primary-foreground" : "bg-muted")
        }
      >
        {user ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
      </div>
      {m.plan ? (
        <AiPlanStepList steps={m.plan} />
      ) : m.edits?.length ? (
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {m.content && (
            <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-muted px-4 py-2 text-sm">{m.content}</div>
          )}
          <AiEditList edits={m.edits} />
        </div>
      ) : (
        <div
          className={
            "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2 text-sm " +
            (user ? "bg-primary text-primary-foreground" : "bg-muted")
          }
        >
          {m.content}
          {user && m.about !== undefined && (
            <span className="mt-1 block text-[10px] opacity-75">+ the figures on screen were sent with this</span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The AI Assistant as a side panel, available on every page. Opens (and asks straight away)
 * whenever something calls askAi() — the "Ask AI" buttons beside mismatches and on error toasts.
 * Mounted once in the root layout, inside the store provider.
 */
export function AiAssistantPanel() {
  const chat = useAiChat();
  const [open, setOpen] = useState(false);
  const { send } = chat;
  useEffect(
    () =>
      onAskAi((req) => {
        setOpen(true);
        void send(req.question, req.about);
      }),
    [send],
  );
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="right" className="flex w-full flex-col gap-3 sm:max-w-lg">
        <SheetHeader className="space-y-1 pr-8">
          <SheetTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" /> AI Assistant
          </SheetTitle>
          <SheetDescription>Sees all your data and can suggest fixes — nothing changes until you click Apply.</SheetDescription>
        </SheetHeader>
        <AiChatView chat={chat} placeholder="Ask a follow-up…" />
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" className="gap-1 text-xs" onClick={chat.reset}>
            <RotateCcw className="h-3 w-3" /> New conversation
          </Button>
          <AiChangeLogButton />
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** A small "Ask AI" button for beside a mismatch, warning or error — opens the panel and asks. */
export function AskAiButton({
  question,
  about,
  label = "Ask AI why",
  className = "",
}: {
  question: string;
  about?: unknown;
  label?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        askAi({ question, about });
      }}
      className={`inline-flex shrink-0 items-center gap-1 rounded border border-primary/30 bg-background px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10 ${className}`}
      title="Open the AI Assistant and ask about this"
    >
      <Sparkles className="h-3 w-3" /> {label}
    </button>
  );
}
