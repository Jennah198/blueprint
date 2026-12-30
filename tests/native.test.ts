import { expect, test } from "vitest";
import { chooseFiles } from "@/lib/github";
import { buildFacts } from "@/lib/analyze";
import { sectionFiles } from "@/lib/llm/context";
import type { Snapshot } from "@/lib/github";

const entry = (path: string) => ({ path, size: 100 });

test("C++: a project's own source is read before the library copied into it", () => {
  const own = [...Array(60)].map((_, i) => `src/crypto/part${i}.cpp`);
  const picked = chooseFiles([...own, ...[...Array(200)].map((_, i) => `third_party/lib/src/f${i}.c`)].map(entry));
  expect(picked.filter((p) => p.startsWith("src/"))).toHaveLength(60);
  expect(picked.filter((p) => p.startsWith("third_party/")).length).toBeLessThanOrEqual(2);
});

test("C: a hundred variants' api.h don't take the places of the code", () => {
  const variants = [...Array(100)].flatMap((_, i) => [`src/sig/v${i}/api.h`, `src/sig/v${i}/params.h`]);
  const kem = [...Array(30)].map((_, i) => `src/kem/kem${i}.c`);
  const picked = chooseFiles([...variants, ...kem].map(entry));
  const first = picked.slice(0, 36); // 30 sources, then three of each repeated header; spare places are filled after
  expect(kem.every((p) => first.includes(p))).toBe(true);
  expect(first.filter((p) => p.endsWith("/api.h")).length).toBeLessThanOrEqual(3);
});

test("the AI is shown a C++ project's source for its architecture, not only READMEs", () => {
  const files = { "README.md": "# x", "a/b/README.md": "x", "src/crypto/kem.cpp": "int a;", "include/x/kem.hpp": "int a;", "third_party/z/z.c": "int z;" };
  const facts = buildFacts({ meta: { owner: "o", name: "n", fullName: "o/n", topics: [], sha: "s" }, tree: Object.keys(files).map(entry), files, languages: { "C++": 100 }, commits: [], truncated: false } as unknown as Snapshot);
  const shown = sectionFiles("architecture", facts, files);
  expect(shown).toEqual(expect.arrayContaining(["README.md", "src/crypto/kem.cpp", "include/x/kem.hpp"]));
  expect(shown).not.toContain("third_party/z/z.c");
});
