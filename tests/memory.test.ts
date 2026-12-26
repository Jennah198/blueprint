import { beforeEach, describe, expect, it, vi } from "vitest";

// A minimal localStorage that can be told to run out of space.
class FakeStorage {
  data = new Map<string, string>();
  limit = Infinity;
  get length() { return this.data.size; }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  getItem(k: string) { return this.data.get(k) ?? null; }
  removeItem(k: string) { this.data.delete(k); }
  clear() { this.data.clear(); }
  setItem(k: string, v: string) {
    const size = [...this.data].reduce((n, [a, b]) => n + (a === k ? 0 : a.length + b.length), 0) + k.length + v.length;
    if (size > this.limit) throw new Error("QuotaExceededError");
    this.data.set(k, v);
  }
}

let store: FakeStorage;
beforeEach(() => {
  store = new FakeStorage();
  const proxy = new Proxy(store, { ownKeys: (t) => [...t.data.keys()], getOwnPropertyDescriptor: (t, k) => (t.data.has(String(k)) ? { enumerable: true, configurable: true, value: t.data.get(String(k)) } : undefined) });
  vi.stubGlobal("localStorage", proxy);
  vi.resetModules();
});

const item = (fullName: string) => ({ fullName, description: null, language: "TypeScript", stack: ["React"], stars: 10, sha: "abc1234" });

describe("browser library", () => {
  it("remembers visits, most recent first, counting repeat visits", async () => {
    const m = await import("@/lib/memory");
    m.rememberVisit(item("a/one"));
    m.rememberVisit(item("b/two"));
    m.rememberVisit(item("A/One"));
    const list = m.libraryItems();
    expect(list.map((x) => x.fullName)).toEqual(["A/One", "b/two"]);
    expect(list[0].visits).toBe(2);
  });

  it("carries over the old recent list once", async () => {
    store.setItem("blueprint:recent", JSON.stringify(["x/y", "p/q"]));
    const m = await import("@/lib/memory");
    expect(m.libraryItems().map((x) => x.fullName)).toEqual(["x/y", "p/q"]);
    expect(store.getItem("blueprint:recent")).toBeNull();
  });

  it("saves explanations and chats, counts them, and forgets a repo completely", async () => {
    const m = await import("@/lib/memory");
    m.rememberVisit(item("a/one"));
    m.saveExplanation("a/one", "overview", { sha: "abc", data: { summary: "hi" }, by: "groq", at: new Date().toISOString() });
    m.saveChat("a/one", "ask", [{ role: "user", content: "what is this?" }]);
    expect(m.loadExplanation<{ summary: string }>("A/ONE", "overview")?.data.summary).toBe("hi");
    expect(m.loadChat("a/one", "ask")).toHaveLength(1);
    expect(m.savedCounts("a/one")).toEqual({ explanations: 1, chats: 1 });
    m.forgetRepo("a/one");
    expect(m.libraryItems()).toHaveLength(0);
    expect(m.loadExplanation("a/one", "overview")).toBeNull();
    expect(m.loadChat("a/one", "ask")).toEqual([]);
  });

  it("frees the oldest entries when storage is full instead of failing", async () => {
    const m = await import("@/lib/memory");
    store.limit = 6000;
    const big = "x".repeat(900);
    for (let i = 0; i < 12; i++) m.saveExplanation(`o/r${i}`, "overview", { sha: "s", data: big, by: "g", at: "" });
    expect(m.loadExplanation("o/r11", "overview")).not.toBeNull(); // newest kept
    expect(m.loadExplanation("o/r0", "overview")).toBeNull(); // oldest evicted
  });

  it("clearing everything keeps AI settings", async () => {
    const m = await import("@/lib/memory");
    store.setItem("blueprint:settings", "{}");
    m.rememberVisit(item("a/one"));
    m.forgetEverything();
    expect(store.getItem("blueprint:settings")).toBe("{}");
    expect(m.libraryItems()).toHaveLength(0);
  });
});

describe("explore list", () => {
  it("records public repos with enough stars only, newest first, one per repo", async () => {
    vi.stubGlobal("localStorage", undefined);
    const { recordExplored, listExplored } = await import("@/lib/server/explore");
    const facts = (fullName: string, stars: number, priv = false) => ({
      repo: { fullName, description: "d", stars, private: priv }, languages: [{ name: "Python", pct: 90 }], stack: [{ name: "FastAPI" }, { name: "TypeScript" }],
    }) as unknown as Parameters<typeof recordExplored>[0];
    await recordExplored(facts("good/repo", 50));
    await recordExplored(facts("spam/repo", 0));
    await recordExplored(facts("secret/repo", 500, true));
    await recordExplored(facts("other/repo", 9));
    await recordExplored(facts("good/repo", 51));
    const list = await listExplored(10);
    expect(list.map((x) => x.fullName)).toEqual(["good/repo", "other/repo"]);
    expect(list[0].stack).toEqual(["FastAPI"]);
  });
});
