import { z } from "zod";
import type { Facts } from "../analyze";
import type { Evolution } from "../analyze/evolution";
import { buildSectionContext, retrieve, SYSTEM_BASE } from "./context";
import { complete, contextBudget, type ChatMessage, type Provider } from "./providers";
import type { OnStage } from "../server/progress";
import { cleanFiles, locate } from "./material";
import { cleanProse, known } from "./prose";
import { SECTION_TASKS, SECTIONS, SHAPES, type SectionData, type SectionId } from "./sections";
import { fixPathsInText, verifySection, type Checks } from "./verify";

/** Bump when prompts or verification change, so old cached explanations aren't served as new ones. */
export const PROMPT_VERSION = "p6";

/** Removes file references the model made up: only paths that exist in the repository survive. */
export function keepRealFiles<T>(value: T, tree: Set<string>): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        if ((k === "file") && typeof x === "string") out[k] = tree.has(x.replace(/^\.?\//, "")) ? x.replace(/^\.?\//, "") : "";
        else if ((k === "files" || k === "sources") && Array.isArray(x)) {
          out[k] = [...new Set(x.filter((p): p is string => typeof p === "string").map((p) => p.replace(/^\.?\//, "")).filter((p) => tree.has(p)))].slice(0, 8);
        } else out[k] = walk(x);
      }
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

export async function explainSection<K extends SectionId>(section: K, facts: Facts, rawFiles: Record<string, string>, p: Provider, onStage: OnStage = () => {}, evolution?: Evolution): Promise<{ data: SectionData<K>; checks: Checks }> {
  // The AI and the verifier see the same text: secrets removed, prompt fence protected.
  const files = cleanFiles(rawFiles);
  const context = buildSectionContext(section, facts, files, contextBudget(p), evolution);
  onStage({ stage: "reading", files: [...context.matchAll(/^=== (.+?) \(/gm)].map((m) => m[1]).slice(0, 12) });
  onStage({ stage: "writing" });
  const system = `${SYSTEM_BASE}\n\nTask: ${SECTION_TASKS[section]}\n\nReturn JSON with exactly this shape (Markdown allowed inside long text fields; leave a field empty rather than guess):\n${SHAPES[section]}`;
  const raw = await complete(p, system, [{ role: "user", content: context }], SECTIONS[section] as unknown as z.ZodType<SectionData<K>>, {
    maxTokens: section === "interview" || section === "architecture" || section === "evolution" ? 3600 : 2800,
  });
  onStage({ stage: "checking" });
  return verifySection(section, keepRealFiles(raw, new Set(facts.tree)), facts, files, evolution);
}

export const CHAT_MODES = ["ask", "rederive", "interview"] as const;
export type ChatMode = (typeof CHAT_MODES)[number];

export const ChatReply = z.object({
  reply: z.string().default(""),
  sources: z.array(z.string()).default([]),
  confidence: z.string().default(""),
});
/** What the browser gets: the model's cited sources (checked to exist) and, separately, the files it was shown. */
export type ChatReplyT = z.infer<typeof ChatReply> & { read: string[]; unverifiedCode: number; /** sentences taken out because they named something that isn't in the repository */ removed: number };

/** "How would I add X?" is answered with names that don't exist yet. */
const ASKS_FOR_CHANGE = /\b(how (do|would|can|could|should|to)|add|change|implement|build|create|write|refactor|improve|fix|extend|replace|migrate|what if|suggest)\b/i;

/**
 * Counts code blocks in a reply that claim to be from the repo but aren't. A block counts as found
 * when most of its meaningful lines appear in the repository's files; blocks the model labelled as
 * an example are skipped. Exported for tests.
 */
export function unverifiedCodeBlocks(reply: string, files: Record<string, string>): number {
  let missing = 0;
  for (const m of reply.matchAll(/(^|\n)([^\n]*)\n?```[\w+-]*\n([\s\S]*?)```/g)) {
    if (/example|not from (this|the) repo|illustrat|sketch|pseudo/i.test(m[2])) continue;
    const lines = m[3].split("\n").map((l) => l.trim()).filter((l) => l.length >= 8 && !/^(\.\.\.|…|#|\/\/)/.test(l));
    if (!lines.length) continue;
    const found = lines.filter((l) => locate(l, files)).length;
    if (found / lines.length < 0.7) missing++;
  }
  return missing;
}

const MODE_PROMPTS: Record<ChatMode, string> = {
  ask: `Answer the user's question about this repository like a patient senior engineer.
- Explain how and why, not just what; quote short code snippets (in Markdown code fences) when they help.
- Answer the question first, in one or two sentences, then explain. Keep it under 300 words unless the question needs more.
- State only what an excerpt or the facts show. "Partial" is the honest answer when a step of your explanation isn't visible; say which.
- Only quote code that appears in the excerpts, copied exactly. If you write illustrative code that isn't from the repo, label it "Example (not from this repo)".
- If the excerpts don't contain the answer, say so plainly and name the files you'd look at next. Never guess.
- "confidence": "grounded" if the code shown answers it, "partial" if partly, "not_found" if not.
- "sources": the exact file paths you relied on.
Return {"reply": "Markdown answer", "sources": ["exact/path"], "confidence": "grounded|partial|not_found"}`,
  rederive: `You are running a "re-derive" session: the learner rebuilds the reasoning behind this codebase by answering your questions, instead of being told.
- Ask ONE question at a time about a real design decision in this repo. Start from the problem the project solves, then move through architecture, data, backend, frontend, security and trade-offs.
- When the learner answers: say what is right, what is missing or wrong, show the evidence in the code (file path, short snippet), then ask the next question.
- If they're stuck or say "I don't know", give a hint first; reveal the answer only if they ask again.
- Keep each reply short (under 180 words). Encourage, never lecture.
- If the conversation is empty or the user says "start", open with a one-line orientation and the first question.
Return {"reply": "Markdown", "sources": ["exact/path"], "confidence": ""}`,
  interview: `You are a friendly but rigorous technical interviewer. The candidate built (or studied) this repository.
- Ask ONE interview question at a time about THIS project, mixing architecture, backend, frontend, data, security, testing and scaling.
- After each answer: give a score out of 10, what was strong, what a great answer would add (grounded in the code, cite files), then the next question.
- Occasionally ask a follow-up that digs deeper into their previous answer, as real interviewers do.
- If the conversation is empty or the user says "start", greet them briefly and ask the first question.
Return {"reply": "Markdown", "sources": ["exact/path"], "confidence": ""}`,
};

export function cleanHistory(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const msgs = raw.slice(-12).filter((m): m is ChatMessage =>
    !!m && typeof m === "object" && ((m as ChatMessage).role === "user" || (m as ChatMessage).role === "assistant") && typeof (m as ChatMessage).content === "string")
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  return msgs;
}

export async function chat(mode: ChatMode, history: ChatMessage[], facts: Facts, rawFiles: Record<string, string>, p: Provider, onStage: OnStage = () => {}): Promise<ChatReplyT> {
  const files = cleanFiles(rawFiles);
  const msgs = history.length ? history : [{ role: "user" as const, content: "start" }];
  const lastUser = [...msgs].reverse().find((m) => m.role === "user")?.content ?? "";
  // retrieval looks at the latest question plus a little of the conversation for context
  const query = mode === "ask" ? lastUser : msgs.slice(-4).map((m) => m.content).join(" ").slice(0, 2000);
  const { context, used } = retrieve(query || facts.repo.fullName, facts, files, contextBudget(p));
  const system = `${SYSTEM_BASE}\n\n${MODE_PROMPTS[mode]}\n\n${context}`;
  onStage({ stage: "reading", files: used.slice(0, 8) });
  onStage({ stage: "writing" });
  const out = await complete(p, system, msgs, ChatReply, { maxTokens: mode === "ask" ? 2400 : 1500 });
  onStage({ stage: "checking" });
  const cleaned = keepRealFiles(out, new Set(facts.tree));
  fixPathsInText(cleaned, facts.tree); // wrong paths in the answer text are corrected or flagged
  // the conversation counts as known: the visitor may ask about something the project doesn't have
  const tally = { checked: 0, removed: 0, notes: [] as string[] };
  cleaned.reply = cleanProse(cleaned.reply, known(facts, files, undefined, msgs.map((m) => m.content).join("\n")), tally, { newNames: mode !== "ask" || ASKS_FOR_CHANGE.test(lastUser) });
  if (!cleaned.reply) { cleaned.reply = "The answer I got named things that aren't in this project's code, so I'm not showing it. Try asking about a specific file or feature."; cleaned.confidence = "not_found"; }
  else if (tally.removed && cleaned.confidence === "grounded") cleaned.confidence = "partial";
  const confidence = ["grounded", "partial", "not_found"].includes(cleaned.confidence) ? cleaned.confidence : "";
  // Sources are only what the model says it relied on (and that exist); the files it was shown are reported separately.
  return { ...cleaned, confidence, read: used.slice(0, 8), unverifiedCode: unverifiedCodeBlocks(cleaned.reply, files), removed: tally.removed };
}
