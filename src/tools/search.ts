import type { ToolContext } from "./context.js";
import { collectRepoChunks } from "../services/indexing.js";
import { finalizeOutput } from "../security/redact.js";

const RESULT_LIMIT = 10;
const SNIPPET_MAX_CHARS = 700;

export async function searchDocumentation(
  ctx: ToolContext,
  args: { repository_path: string; query: string },
): Promise<string> {
  const { gitService, fileService, searchService, config } = ctx;
  const repoPath = await gitService.resolveRepository(args.repository_path);
  const query = args.query.trim();
  if (!query) throw new Error("query must not be empty.");

  const state = await gitService.getIndexState(repoPath);
  if (searchService.needsRebuild(repoPath, state)) {
    const { chunks, metadata } = await collectRepoChunks(
      gitService,
      fileService,
      repoPath,
      config.maxIndexFiles,
    );
    searchService.buildIndex(repoPath, chunks, state, metadata);
  }

  const results = searchService.search(repoPath, query, RESULT_LIMIT);
  const metadata = searchService.getMetadata(repoPath);

  if (results.length === 0) {
    return [
      `No results for "${query}" in ${repoPath}.`,
      metadata
        ? `(Index covers ${metadata.fileCount} git-visible files.)`
        : "",
      "Tips: retry with different or more specific technical terms, or use search_code for exact identifiers and regex patterns.",
    ]
      .filter(Boolean)
      .join("\n");
  }

  const output: string[] = [];
  output.push(`# Search results for "${query}"\n`);
  output.push(
    `${results.length} match(es) in ${repoPath}` +
      (metadata
        ? ` (index: ${metadata.fileCount} files, ${metadata.chunkCount} sections${metadata.truncated ? ", truncated at file cap" : ""})`
        : "") +
      "\n",
  );

  results.forEach((result, i) => {
    output.push(
      `## ${i + 1}. ${result.filePath} (lines ${result.startLine}–${result.endLine}) — ${result.type}, relevance ${result.relevance.toFixed(2)}`,
    );
    const snippet = makeSnippet(result.text, query);
    if (result.type === "code") {
      output.push("```");
      output.push(snippet);
      output.push("```");
    } else {
      output.push(snippet);
    }
    output.push("");
  });

  output.push(
    "*Use fetch_file with the file_path (and line range) of a result to read more context.*",
  );

  return finalizeOutput(output.join("\n"), config.redactSecrets);
}

/**
 * Trim a chunk to a readable excerpt centered on the densest cluster of
 * query words.
 */
function makeSnippet(text: string, query: string): string {
  if (text.length <= SNIPPET_MAX_CHARS) return text;

  const words = query
    .toLowerCase()
    .replace(/["']/g, "")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const lower = text.toLowerCase();

  let bestStart = 0;
  let bestScore = -1;
  const step = 100;
  for (let start = 0; start < text.length; start += step) {
    const window = lower.slice(start, start + SNIPPET_MAX_CHARS);
    let score = 0;
    for (const word of words) {
      if (window.includes(word)) score++;
    }
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
    }
    if (start + SNIPPET_MAX_CHARS >= text.length) break;
  }

  const snippet = text.slice(bestStart, bestStart + SNIPPET_MAX_CHARS);
  const prefix = bestStart > 0 ? "…" : "";
  const suffix = bestStart + SNIPPET_MAX_CHARS < text.length ? "…" : "";
  return `${prefix}${snippet}${suffix}`;
}
