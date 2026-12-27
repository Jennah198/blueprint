import "server-only";
import { neutralize, redact } from "../llm/material";
import { bump, incr, peek, pushList, readList, top } from "./store";

/**
 * A small, private error log: what failed on the server, where and how often, shown on the owner's
 * /stats page. Only failures on Blueprint's side are kept (provider errors, timeouts, crashes), not
 * visitor mistakes like a misspelt repo. No IP addresses, no user ids, no private repo names, and
 * messages go through the same secret redaction as repository text.
 */
export type ErrorEntry = { at: string; where: string; status: number; code?: string; message: string; repo?: string };

const LOG = "errors:v1:log";
const day = () => new Date().toISOString().slice(0, 10);

export function clean(message: string): string {
  return neutralize(redact(message))
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]") // IPv4
    .replace(/\b[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){4,7}\b/gi, "[ip]") // IPv6
    .replace(/\b(gh[opusr]_|github_pat_|gsk_|sk-ant-|sk-)[\w-]+/g, "[secret removed]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}|\bAQ\.[A-Za-z0-9_-]{20,}/g, "[secret removed]")
    .slice(0, 300);
}

/**
 * Whether a failure is Blueprint's problem (worth logging) rather than the visitor's. `site` is true when
 * it happened on the site's own AI key: a rejected or rate-limited site key matters, a visitor's doesn't.
 */
export function worthLogging(status: number, code?: string, site = false): boolean {
  if (code === "bad_output" || code === "upstream" || code === "refused") return true;
  if (code === "busy" || code === "auth" || code === "quota") return site;
  return status >= 500;
}

export async function recordError(e: Omit<ErrorEntry, "at" | "message"> & { message: string }): Promise<void> {
  try {
    const entry: ErrorEntry = { ...e, at: new Date().toISOString(), message: clean(e.message) };
    await Promise.all([
      pushList(LOG, entry, 200),
      incr(`errors:v1:day:${day()}`, 40 * 86400),
      bump("errors:v1:where", `${e.where} · ${e.code ?? e.status}`),
    ]);
    await alert(entry);
  } catch { /* logging must never break a response */ }
}

/**
 * Optional: a Telegram message to the site owner when something breaks, at most once an hour for each
 * kind of failure, so a bad day is one message and not hundreds. Off unless both ALERT_TELEGRAM_BOT_TOKEN
 * and ALERT_TELEGRAM_CHAT_ID are set. Sends only the already-cleaned entry: no IPs, accounts or secrets.
 */
export async function alert(entry: ErrorEntry, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const token = process.env.ALERT_TELEGRAM_BOT_TOKEN, chat = process.env.ALERT_TELEGRAM_CHAT_ID;
  if (!token || !chat || !/^\d+:[\w-]+$/.test(token)) return false;
  const kind = `${entry.where}:${entry.code ?? entry.status}`;
  if ((await incr(`alert:v1:${kind}:${new Date().toISOString().slice(0, 13)}`, 3600)) > 1) return false;
  const text = `Blueprint: ${entry.where} failed (${entry.code ?? entry.status}).\n${entry.message}\nMore on /stats.`;
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function readErrors(limit = 30): Promise<{ recent: ErrorEntry[]; today: number; byKind: { name: string; count: number }[] }> {
  const [recent, today, byKind] = await Promise.all([
    readList<ErrorEntry>(LOG, limit),
    peek(`errors:v1:day:${day()}`),
    top("errors:v1:where", 8),
  ]);
  return { recent, today: Number(today ?? 0), byKind: byKind.map((k) => ({ name: k.member, count: k.score })) };
}
