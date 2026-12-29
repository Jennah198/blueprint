"use client";

import { useContext, useEffect, useRef, useState } from "react";
import type { Facts } from "@/lib/analyze";
import { apiProgress, ApiError, type Progress } from "@/lib/client";
import { ProgressSteps } from "../AiBlock";
import { loadChat, saveChat } from "@/lib/memory";
import { AiBlock } from "../AiBlock";
import { Markdown } from "../Markdown";
import { useSettings } from "../Settings";
import { Badge, FileLink, Inline, Panel, RepoContext } from "../ui";

type Msg = { role: "user" | "assistant"; content: string; sources?: string[]; read?: string[]; confidence?: string; unverifiedCode?: number; removed?: number };
type Mode = "ask" | "rederive" | "interview";
const START = "start";
const chats = new Map<string, Msg[]>();

function Chat({ mode, placeholder, suggestions, startLabel }: { mode: Mode; placeholder: string; suggestions?: string[]; startLabel?: string }) {
  const { owner, repo, isPrivate, aiAllowed } = useContext(RepoContext);
  const { settings, open } = useSettings();
  const key = `${owner}/${repo}:${mode}`;
  const [msgs, setMsgs] = useState<Msg[]>(() => chats.get(key) ?? (isPrivate ? [] : loadChat(`${owner}/${repo}`, mode)));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [filesRead, setFilesRead] = useState<string[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chats.set(key, msgs);
    if (!isPrivate) saveChat(`${owner}/${repo}`, mode, msgs); // private conversations stay in this page only
  }, [key, msgs, isPrivate, owner, repo, mode]);
  useEffect(() => { if (msgs.length) end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [msgs.length, busy]);

  const send = async (text: string) => {
    const content = text.trim();
    if (busy || !aiAllowed || (!content && mode === "ask")) return;
    const next: Msg[] = [...msgs, { role: "user", content: content || START }];
    setMsgs(next);
    setInput("");
    setBusy(true);
    setProgress(null);
    setFilesRead([]);
    setError(null);
    try {
      const r = await apiProgress<{ reply: string; sources: string[]; read?: string[]; confidence: string; unverifiedCode?: number; removed?: number }>("/api/chat", {
        owner, repo, mode, allowPrivateAi: isPrivate && aiAllowed, messages: next.map(({ role, content }) => ({ role, content })),
      }, settings, (p) => { setProgress(p); if (p.stage === "reading") setFilesRead(p.files); });
      setMsgs([...next, { role: "assistant", content: r.reply || "(no answer)", sources: r.sources, read: r.read, confidence: r.confidence, unverifiedCode: r.unverifiedCode, removed: r.removed }]);
    } catch (e) {
      setMsgs(msgs);
      setInput(content === START ? "" : content);
      setError(e instanceof ApiError ? e : new ApiError("Something went wrong.", 0));
    } finally {
      setBusy(false);
    }
  };

  const visible = msgs.filter((m, i) => !(i === 0 && m.role === "user" && m.content === START));

  return (
    <div className="rounded-xl border border-line bg-paper">
      <div className="max-h-[60vh] min-h-48 space-y-4 overflow-y-auto p-5" aria-live="polite">
        {!visible.length && !busy && (
          <div className="py-6 text-center">
            {startLabel ? (
              <button onClick={() => send(START)} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-chalk px-4 text-sm font-medium text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.4)] transition-[background-color,transform] duration-150 hover:opacity-90 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40">{startLabel}</button>
            ) : suggestions?.length ? (
              <div className="flex flex-wrap justify-center gap-2">
                {suggestions.map((s) => <button key={s} onClick={() => send(s)} className="rounded-lg border border-line px-3 py-2 text-left text-[13px] text-muted transition-colors duration-150 hover:border-line-strong hover:text-chalk">{s}</button>)}
              </div>
            ) : null}
          </div>
        )}
        {visible.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : ""}>
            {m.role === "user" ? (
              <p className="max-w-[85%] whitespace-pre-wrap rounded-xl bg-paper-2 px-4 py-2 text-sm">{m.content}</p>
            ) : (
              <div className="max-w-full">
                <Markdown text={m.content} className="text-sm" />
                {(m.sources?.length || m.confidence === "not_found" || m.unverifiedCode || m.removed) ? (
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {m.confidence === "not_found" && <Badge tone="medium">not found in the code shown</Badge>}
                    {m.confidence === "partial" && <Badge tone="plain">partly answered</Badge>}
                    {!!m.unverifiedCode && <Badge tone="medium">{m.unverifiedCode === 1 ? "1 code sample isn't copied from this repo" : `${m.unverifiedCode} code samples aren't copied from this repo`}</Badge>}
                    {!!m.removed && <Badge tone="plain">{m.removed === 1 ? "1 sentence removed: not backed by the code" : `${m.removed} sentences removed: not backed by the code`}</Badge>}
                    {m.sources?.map((s) => <FileLink key={s} path={s} />)}
                  </div>
                ) : null}
                {m.read && m.read.length > 0 && (
                  <details className="mt-1 text-xs text-faint">
                    <summary className="cursor-pointer select-none hover:text-muted">Files the AI read for this answer ({m.read.length})</summary>
                    <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1">{m.read.map((s) => <FileLink key={s} path={s} className="text-[0.7rem]" />)}</p>
                  </details>
                )}
              </div>
            )}
          </div>
        ))}
        {!aiAllowed && <p className="text-center text-xs text-amber">AI is off for this private repository. You can turn it on at the top of the page</p>}
        {busy && <ProgressSteps progress={progress} files={filesRead} />}
        <div ref={end} />
      </div>
      {error && (
        <div role="alert" className="mx-5 mb-3 rounded-lg border border-amber/30 bg-amber/5 p-3 text-sm text-amber">
          {error.message}
          {(error.code === "quota" || error.code === "busy" || error.code === "auth") && <button onClick={open} className="ml-2 underline underline-offset-4">Open AI settings</button>}
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void send(input); }} className="flex gap-2 border-t border-line p-3">
        <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={2} maxLength={3000} placeholder={placeholder} aria-label={placeholder}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); } }}
          className="min-h-11 flex-1 resize-y rounded-lg border border-line bg-ink px-3 py-2 text-sm outline-none transition-colors focus:border-cyan/60" />
        <div className="flex flex-col gap-1">
          <button type="submit" disabled={busy || !input.trim()} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-chalk px-4 text-sm font-medium text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.4)] transition-[background-color,transform] duration-150 hover:opacity-90 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40">Send</button>
          {msgs.length > 0 && <button type="button" onClick={() => { setMsgs([]); setError(null); }} className="h-6 text-xs text-faint transition-colors hover:text-chalk">Clear</button>}
        </div>
      </form>
    </div>
  );
}

export function AskTab({ facts }: { facts: Facts }) {
  const [mode, setMode] = useState<"ask" | "rederive">("ask");
  const hasData = facts.dataModel.entities.length > 0;
  const hasApi = facts.routes.some((r) => r.kind === "api");
  const suggestions = [
    "Walk me through what happens when a user uses the main feature",
    hasApi ? "How is a request handled from route to database?" : "How is the code organised and why?",
    hasData ? "Explain the data model and how the entities relate" : "Where does the app keep its data?",
    "How does authentication work here?",
    "If I wanted to add a new feature, which files would I change?",
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Chat mode">
        {([["ask", "Ask anything"], ["rederive", "Re-derive the design"]] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={mode === id} onClick={() => setMode(id)}
            className={`rounded-full border px-4 py-1.5 text-sm ${mode === id ? "border-cyan bg-cyan/10 text-chalk" : "border-line text-muted hover:text-chalk"}`}>{label}</button>
        ))}
      </div>
      {mode === "ask" ? (
        <>
          <p className="text-sm text-muted">Ask about anything in this repository. Answers come from the relevant files, linked so you can check them.</p>
          <Chat key="ask" mode="ask" placeholder="Ask a question about this code…" suggestions={suggestions} />
        </>
      ) : (
        <>
          <p className="text-sm text-muted">
            Instead of being told, you work out why it was built this way: the tutor asks one question at a time and checks your
            answer against the code. This is the best way to really own a project you built with AI before an interview.
          </p>
          <Chat key="rederive" mode="rederive" placeholder="Your answer (or “hint”)…" startLabel="Start re-deriving" />
        </>
      )}
    </div>
  );
}

export function InterviewTab() {
  const [practice, setPractice] = useState(false);
  return (
    <div className="space-y-6">
      <AiBlock section="interview" intro="Get a 30-second pitch for the project and interview questions about it, from basic to deep, each with a strong model answer grounded in the code.">
        {(d) => (
          <div className="space-y-5">
            {d.pitch && <Panel kicker="Your 30-second pitch"><p className="leading-relaxed"><Inline text={d.pitch} /></p></Panel>}
            <ol className="space-y-3">
              {d.questions.map((q, i) => (
                <li key={i} className="rounded-xl border border-line bg-paper/80 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs tabular-nums text-faint">Q{i + 1}</span>
                    {q.topic && <Badge tone={q.topic === "security" ? "medium" : "plain"}>{q.topic}</Badge>}
                    {q.level && <Badge>{q.level}</Badge>}
                  </div>
                  <p className="mt-2 font-medium"><Inline text={q.question} /></p>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-muted transition-colors hover:text-chalk">Try answering first, then reveal a strong answer</summary>
                    <Markdown text={q.answer} className="mt-2 border-l-2 border-cyan/40 pl-3 text-sm" />
                    {q.followUp && <p className="mt-2 text-sm text-muted"><span className="text-faint">Likely follow-up:</span> <Inline text={q.followUp} /></p>}
                  </details>
                </li>
              ))}
            </ol>
          </div>
        )}
      </AiBlock>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-medium">Mock interview</h2>
            <p className="text-sm text-muted">An interviewer asks about this project one question at a time and scores each answer out of 10, citing the code.</p>
          </div>
          {!practice && <button onClick={() => setPractice(true)} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-line-strong bg-paper-2 px-4 text-sm text-chalk transition-[background-color,border-color,transform] duration-150 hover:border-faint/60 active:scale-[0.98]">Practise now</button>}
        </div>
        {practice && <Chat mode="interview" placeholder="Your answer…" startLabel="Begin the interview" />}
      </section>
    </div>
  );
}
