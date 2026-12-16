/**
 * "Ask AI" from anywhere: a mismatch, a warning, an error toast. Calling askAi() opens the AI
 * Assistant side panel (src/components/AiAssistantPanel.tsx, mounted once in the root layout) and
 * sends the question straight away, with `about` — the figures on screen that the question is
 * about — attached alongside the whole-portfolio data. Plain module (no React) so it can be called
 * from non-component code such as the global toast.error patch in src/lib/toast.ts.
 */
export interface AskAiRequest {
  /** What to ask, in the landlord's words, e.g. "Why doesn't this statement match?" */
  question: string;
  /** The specific figures on screen — sent with the question so the answer is about them. */
  about?: unknown;
}

type Listener = (req: AskAiRequest) => void;
const listeners = new Set<Listener>();

export function askAi(req: AskAiRequest) {
  for (const l of listeners) l(req);
}

/** True once the AI Assistant panel is mounted (signed in) — nothing to open before that. */
export function canAskAi(): boolean {
  return listeners.size > 0;
}

export function onAskAi(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
