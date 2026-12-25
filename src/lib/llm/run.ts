import { z } from "zod";
import type { Facts } from "../analyze";
import { buildSectionContext, retrieve, SYSTEM_BASE } from "./context";
import { complete, contextBudget, type ChatMessage, type Provider } from "./providers";
import { SECTION_TASKS, SECTIONS, SHAPES, type SectionData, type SectionId } from "./sections";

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

export async function explainSection<K extends SectionId>(section: K, facts: Facts, files: Record<string, string>, p: Provider): Promise<SectionData<K>> {
  const context = buildSectionContext(section, facts, files, contextBudget(p));
  const system = `${SYSTEM_BASE}\n\nTask: ${SECTION_TASKS[section]}\n\nReturn JSON with exactly this shape (keep strings concise; Markdown allowed inside long text fields):\n${SHAPES[section]}`;
  const data = await complete(p, system, [{ role: "user", content: context }], SECTIONS[section] as unknown as z.ZodType<SectionData<K>>, {
    maxTokens: section === "interview" || section === "architecture" ? 3600 : 2800,
  });
  return keepRealFiles(data, new Set(facts.tree));
}

export const CHAT_MODES = ["ask", "rederive", "interview"] as const;
export type ChatMode = (typeof CHAT_MODES)[number];

export const ChatReply = z.object({
  reply: z.string().default(""),
  sources: z.array(z.string()).default([]),
  confidence: z.string().default(""),
});
export type ChatReplyT = z.infer<typeof ChatReply>;

const MODE_PROMPTS: Record<ChatMode, string> = {
  ask: `Answer the user's question about this repository like a patient senior engineer.
- Explain how and why, not just what; quote short code snippets (in Markdown code fences) when they help.
- If the excerpts don't contain the answer, say what you'd look at next (file names) instead of guessing.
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

export async function chat(mode: ChatMode, history: ChatMessage[], facts: Facts, files: Record<string, string>, p: Provider): Promise<ChatReplyT> {
  const msgs = history.length ? history : [{ role: "user" as const, content: "start" }];
  const lastUser = [...msgs].reverse().find((m) => m.role === "user")?.content ?? "";
  // retrieval looks at the latest question plus a little of the conversation for context
  const query = mode === "ask" ? lastUser : msgs.slice(-4).map((m) => m.content).join(" ").slice(0, 2000);
  const { context, used } = retrieve(query || facts.repo.fullName, facts, files, contextBudget(p));
  const system = `${SYSTEM_BASE}\n\n${MODE_PROMPTS[mode]}\n\n${context}`;
  const out = await complete(p, system, msgs, ChatReply, { maxTokens: mode === "ask" ? 2400 : 1500 });
  const cleaned = keepRealFiles(out, new Set(facts.tree));
  if (!cleaned.sources.length && mode === "ask") cleaned.sources = used.slice(0, 3);
  return cleaned;
}
