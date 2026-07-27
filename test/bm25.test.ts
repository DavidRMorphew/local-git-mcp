import { describe, expect, it } from "vitest";
import { Bm25Engine } from "../src/services/bm25-engine.js";
import type { IndexedChunk } from "../src/services/search-types.js";

function chunk(
  filePath: string,
  text: string,
  type: "documentation" | "code" = "code",
  title?: string,
): IndexedChunk {
  return {
    filePath,
    title: title ?? filePath,
    text,
    startLine: 1,
    endLine: 5,
    type,
  };
}

const CORPUS: IndexedChunk[] = [
  chunk(
    "src/rate-limiter.ts",
    "Rate limiting middleware. Enforces request quotas per client using a sliding window counter.",
  ),
  chunk(
    "src/auth.ts",
    "export function handleLogin(user, password) { return sessionStore.create(user); }",
  ),
  chunk(
    "docs/setup.md",
    "# Setup\nInstall dependencies and configure the environment before running.",
    "documentation",
    "Setup Guide",
  ),
  chunk("src/logger.ts", "Basic logger with levels: debug, info, warn, error."),
];

describe("Bm25Engine", () => {
  const engine = new Bm25Engine(CORPUS);

  it("finds concept matches through synonym expansion", () => {
    // "throttle" appears nowhere in the corpus; "rate limiting" does.
    const results = engine.search("throttle", 10);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].filePath).toBe("src/rate-limiter.ts");
  });

  it("matches camelCase identifiers from separate words", () => {
    const results = engine.search("handle login", 10);
    expect(results[0].filePath).toBe("src/auth.ts");
  });

  it("matches separate words from a camelCase query", () => {
    const results = engine.search("handleLogin", 10);
    expect(results[0].filePath).toBe("src/auth.ts");
    expect(results[0].relevance).toBe(1);
  });

  it("reaches documents via synonyms of what they contain", () => {
    // "bootstrap" is a synonym of setup/install.
    const results = engine.search("bootstrap the project", 10);
    expect(results.some((r) => r.filePath === "docs/setup.md")).toBe(true);
  });

  it("enforces quoted phrases", () => {
    const hit = engine.search('"sliding window"', 10);
    expect(hit.length).toBe(1);
    expect(hit[0].filePath).toBe("src/rate-limiter.ts");

    const miss = engine.search('"sliding quota"', 10);
    expect(miss.length).toBe(0);
  });

  it("returns nothing for empty or unmatched queries", () => {
    expect(engine.search("", 10)).toEqual([]);
    expect(engine.search("zzzqqqxyzzy", 10)).toEqual([]);
  });

  it("normalizes relevance to 1.0 for the top result", () => {
    const results = engine.search("logger error levels", 10);
    expect(results[0].filePath).toBe("src/logger.ts");
    expect(results[0].relevance).toBe(1);
    for (const r of results) {
      expect(r.relevance).toBeGreaterThan(0);
      expect(r.relevance).toBeLessThanOrEqual(1);
    }
  });

  it("handles an empty corpus", () => {
    expect(new Bm25Engine([]).search("anything", 5)).toEqual([]);
  });
});
