import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Sparkles } from "lucide-react";
import { AiChatView } from "@/components/AiAssistantPanel";
import { AiChangeLogButton } from "@/components/AiEditList";
import { useAiChat } from "@/lib/useAiChat";

export const Route = createFileRoute("/copilot")({
  head: () => ({
    meta: [
      { title: "AI Assistant — Landlord OS" },
      { name: "description", content: "Ask AI about arrears, notices, yields and upcoming tasks." },
    ],
  }),
  component: CopilotPage,
});

const SUGGESTIONS = [
  "Who is in arrears right now?",
  "Which agent statements are waiting for review, and do they balance?",
  "Has every tenant been invoiced and paid for water this FY?",
  "Fix the Junee St agent statement that's waiting for review",
  "Show my highest yielding property",
  "What are my upcoming tasks?",
  "Draft an overdue notice for a tenant",
];

function CopilotPage() {
  // Whole-portfolio context and the request itself live in useAiChat (shared with the side panel
  // that "Ask AI" buttons open).
  const chat = useAiChat();
  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Sparkles className="h-6 w-6 text-primary" /> AI Assistant
          </h1>
          <p className="text-sm text-muted-foreground">
            Sees all your data and can suggest fixes — nothing changes until you click Apply, and every change can be undone.
          </p>
        </div>
        <AiChangeLogButton />
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <Badge
            key={s}
            variant="outline"
            className="cursor-pointer px-3 py-1.5 text-xs hover:bg-accent"
            onClick={() => void chat.send(s)}
          >
            {s}
          </Badge>
        ))}
      </div>

      <Card className="flex min-h-0 flex-1 flex-col">
        <CardContent className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          <AiChatView chat={chat} />
        </CardContent>
      </Card>
    </div>
  );
}
