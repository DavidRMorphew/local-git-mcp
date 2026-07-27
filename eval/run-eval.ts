#!/usr/bin/env tsx
/**
 * Retrieval eval harness: measures search quality (bm25 vs fuse) against a
 * repository using query → expected-file cases.
 *
 *   npm run eval                                  # this repo, bundled cases
 *   npm run eval -- --repo /path/to/repo --cases my-cases.json
 *
 * Case file format:
 * {
 *   "description": "…",
 *   "exclude": ["eval/**"],            // globs removed from the index first
 *   "cases": [
 *     { "query": "…", "expect": ["src/foo.ts", "docs/bar.md"] }
 *   ]
 * }
 * A case counts as found at the rank of the first result file that exactly
 * equals (or path-ends-with) any "expect" entry.
 */
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import picomatch from "picomatch";

import { GitService } from "../src/services/git-service.js";
import { FileService } from "../src/services/file-service.js";
import { collectRepoChunks } from "../src/services/indexing.js";
import { createEngine } from "../src/services/search-service.js";
import type {
  IndexedChunk,
  ScoredChunk,
  SearchEngineKind,
} from "../src/services/search-types.js";

interface EvalCase {
  query: string;
  expect: string[];
  note?: string;
}

interface CaseFile {
  description?: string;
  exclude?: string[];
  cases: EvalCase[];
}

const ENGINES: SearchEngineKind[] = ["bm25", "fuse"];
const SEARCH_DEPTH = 50;
const MRR_CUTOFF = 10;

/** Rank (1-based) of the first result file matching any expected path. */
export function fileRank(
  results: ScoredChunk[],
  expected: string[],
): number | null {
  const seen = new Set<string>();
  const fileOrder: string[] = [];
  for (const result of results) {
    if (!seen.has(result.filePath)) {
      seen.add(result.filePath);
      fileOrder.push(result.filePath);
    }
  }
  const matches = (file: string) =>
    expected.some((e) => file === e || file.endsWith(`/${e}`));
  const index = fileOrder.findIndex(matches);
  return index === -1 ? null : index + 1;
}

export function summarize(ranks: Array<number | null>) {
  const total = ranks.length;
  const hitAt = (k: number) =>
    ranks.filter((r) => r !== null && r <= k).length / total;
  const mrr =
    ranks.reduce<number>(
      (sum, r) => sum + (r !== null && r <= MRR_CUTOFF ? 1 / r : 0),
      0,
    ) / total;
  return { hit1: hitAt(1), hit3: hitAt(3), hit10: hitAt(10), mrr };
}

const pct = (x: number) => `${Math.round(x * 100)}%`.padStart(5);
const rankLabel = (r: number | null) => (r === null ? "miss" : `#${r}`);

async function main() {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const projectRoot = resolve(scriptDir, "..");

  const { values } = parseArgs({
    options: {
      repo: { type: "string" },
      cases: { type: "string" },
    },
  });

  const repoArg = values.repo ?? projectRoot;
  const casesPath = resolve(
    values.cases ?? join(scriptDir, "cases", "local-git-mcp.json"),
  );

  const caseFile: CaseFile = JSON.parse(await readFile(casesPath, "utf-8"));
  if (!caseFile.cases?.length) {
    throw new Error(`No cases found in ${casesPath}`);
  }

  const gitService = new GitService([]);
  const fileService = new FileService(1024 * 1024);
  const repoPath = await gitService.resolveRepository(repoArg);

  let { chunks, metadata } = await collectRepoChunks(
    gitService,
    fileService,
    repoPath,
    5000,
  );
  if (caseFile.exclude?.length) {
    const isExcluded = picomatch(caseFile.exclude, { dot: true });
    chunks = chunks.filter((c: IndexedChunk) => !isExcluded(c.filePath));
  }

  console.log(`Retrieval eval: ${caseFile.cases.length} cases`);
  console.log(`Repository: ${repoPath}`);
  console.log(
    `Index: ${metadata.fileCount} files, ${chunks.length} chunks` +
      (caseFile.exclude?.length ? ` (after excluding ${caseFile.exclude.join(", ")})` : ""),
  );

  // Warn about case-file typos: every expected path should be indexed.
  const indexedFiles = new Set(chunks.map((c) => c.filePath));
  for (const c of caseFile.cases) {
    const known = c.expect.some((e) =>
      [...indexedFiles].some((f) => f === e || f.endsWith(`/${e}`)),
    );
    if (!known) {
      console.log(`⚠ expected file not in index for query "${c.query}": ${c.expect.join(", ")}`);
    }
  }

  const ranks = new Map<SearchEngineKind, Array<number | null>>();
  for (const kind of ENGINES) {
    const started = Date.now();
    const engine = createEngine(kind, chunks);
    const buildMs = Date.now() - started;
    const engineRanks: Array<number | null> = [];
    const searchStarted = Date.now();
    for (const c of caseFile.cases) {
      engineRanks.push(fileRank(engine.search(c.query, SEARCH_DEPTH), c.expect));
    }
    const searchMs = Date.now() - searchStarted;
    ranks.set(kind, engineRanks);
    console.log(
      `Engine ${kind}: index built in ${buildMs} ms, ${caseFile.cases.length} queries in ${searchMs} ms`,
    );
  }

  const queryWidth = Math.min(
    52,
    Math.max(...caseFile.cases.map((c) => c.query.length)) + 2,
  );
  console.log(`\n${"query".padEnd(queryWidth)}  bm25   fuse`);
  console.log("-".repeat(queryWidth + 14));
  caseFile.cases.forEach((c, i) => {
    const q = c.query.length > queryWidth ? `${c.query.slice(0, queryWidth - 1)}…` : c.query;
    const b = rankLabel(ranks.get("bm25")![i]).padEnd(6);
    const f = rankLabel(ranks.get("fuse")![i]).padEnd(6);
    console.log(`${q.padEnd(queryWidth)}  ${b} ${f}`);
  });

  console.log(`\n${"metric".padEnd(queryWidth)}  bm25   fuse`);
  console.log("-".repeat(queryWidth + 14));
  const summaries = ENGINES.map((k) => summarize(ranks.get(k)!));
  const row = (label: string, pick: (s: ReturnType<typeof summarize>) => number, fmt: (n: number) => string) =>
    console.log(
      `${label.padEnd(queryWidth)}  ${summaries.map((s) => fmt(pick(s)).padEnd(6)).join(" ")}`,
    );
  row("Hit@1", (s) => s.hit1, pct);
  row("Hit@3", (s) => s.hit3, pct);
  row("Hit@10", (s) => s.hit10, pct);
  row(`MRR@${MRR_CUTOFF}`, (s) => s.mrr, (n) => n.toFixed(2).padStart(5));
}

const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
