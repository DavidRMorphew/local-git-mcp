import { describe, expect, it } from "vitest";
import { chunkCode, chunkMarkdown } from "../src/services/chunker.js";

describe("chunkMarkdown", () => {
  it("splits on headings and tracks 1-based line numbers", () => {
    const intro = ["# Title", "", ...Array(20).fill("Intro text about setup.")];
    const section = ["## Usage", "", ...Array(20).fill("Usage details here.")];
    const content = [...intro, ...section].join("\n");

    const chunks = chunkMarkdown(content);
    expect(chunks.length).toBe(2);
    expect(chunks[0].startLine).toBe(1);
    expect(chunks[0].text).toContain("# Title");
    expect(chunks[1].text).toContain("## Usage");
    expect(chunks[1].startLine).toBe(intro.length + 1);
  });

  it("keeps small documents as a single chunk", () => {
    const chunks = chunkMarkdown("# A\n\nshort\n\n## B\n\nalso short");
    expect(chunks.length).toBe(1);
  });

  it("subdivides oversized heading-less content", () => {
    const content = Array(200).fill("x".repeat(80)).join("\n");
    const chunks = chunkMarkdown(content);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(4200);
    }
  });

  it("returns nothing for empty content", () => {
    expect(chunkMarkdown("")).toEqual([]);
    expect(chunkMarkdown("\n\n\n")).toEqual([]);
  });
});

describe("chunkCode", () => {
  it("produces overlapping windows with correct line ranges", () => {
    const lines = Array.from({ length: 130 }, (_, i) => `line ${i + 1}`);
    const chunks = chunkCode(lines.join("\n"));

    expect(chunks[0].startLine).toBe(1);
    expect(chunks[0].endLine).toBe(60);
    expect(chunks[1].startLine).toBe(51); // 10-line overlap
    expect(chunks.at(-1)!.endLine).toBe(130);
  });

  it("covers every line", () => {
    const lines = Array.from({ length: 95 }, (_, i) => `l${i + 1}`);
    const chunks = chunkCode(lines.join("\n"));
    const covered = new Set<number>();
    for (const chunk of chunks) {
      for (let l = chunk.startLine; l <= chunk.endLine; l++) covered.add(l);
    }
    expect(covered.size).toBe(95);
  });

  it("handles files with very long lines without exceeding the budget", () => {
    const content = Array(10).fill("y".repeat(3000)).join("\n");
    const chunks = chunkCode(content);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(4200);
    }
  });
});
