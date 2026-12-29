import "server-only";
import { errorPayload } from "./guard";

/**
 * Progress while an AI answer is written, as newline-delimited JSON:
 *   {"stage":"reading","files":[...]}  {"stage":"writing"}  {"stage":"checking"}  then {"result":...} or {"error":...}
 *
 * Only progress is streamed, never the AI's words as they arrive: an answer is shown after it has been
 * checked against the code, so a half-written, unchecked claim never reaches the screen.
 */
export type Stage = { stage: "reading"; files: string[] } | { stage: "waiting" } | { stage: "writing" } | { stage: "checking" };
/** The Evolution tab's stages, computed from the code, sent before the commits behind them are found. */
export type Draft = { stage: "draft"; evolution: unknown };
export type OnStage = (s: Stage) => void;

export const wantsProgress = (req: Request) => (req.headers.get("accept") ?? "").includes("application/x-ndjson");

export function progressResponse(where: () => string, work: (send: (s: Stage | Draft) => void) => Promise<unknown>): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(c) {
      const send = (o: unknown) => { try { c.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { /* the visitor left */ } };
      try {
        send({ result: await work(send) });
      } catch (e) {
        send(errorPayload(e, where()));
      }
      try { c.close(); } catch { /* already closed */ }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
