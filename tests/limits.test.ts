import { describe, expect, test } from "vitest";
import { resetIn } from "@/lib/llm/providers";
import { worthLogging } from "@/lib/server/errors";

describe("provider limits are explained honestly", () => {
  test("the wait Groq gives becomes plain words", () => {
    expect(resetIn("Please try again in 45m20.736s. Need more tokens?")).toBe("in about 46 minutes");
    expect(resetIn("try again in 2h3m1s")).toBe("in about 2 hours");
    expect(resetIn("try again in 12.5s")).toBe("in about a minute");
    expect(resetIn("no hint here")).toBe("");
  });
  test("a used-up day is logged only when it's the site's key", () => {
    expect(worthLogging(429, "quota")).toBe(false); // a visitor used their own allowance
    expect(worthLogging(429, "quota", true)).toBe(true); // Groq's daily limit on the site's key
  });
});
