import Fuse from "fuse.js";
import type { IndexedChunk, ScoredChunk, SearchEngine } from "./search-types.js";

/**
 * The original fuzzy-matching engine (v2.0 behavior), kept as a selectable
 * fallback via LOCAL_GIT_MCP_SEARCH_ENGINE=fuse and as the baseline for the
 * retrieval eval harness.
 */
export class FuseEngine implements SearchEngine {
  private readonly fuse: Fuse<IndexedChunk>;

  constructor(chunks: IndexedChunk[]) {
    this.fuse = new Fuse(chunks, {
      keys: [
        { name: "text", weight: 0.6 },
        { name: "title", weight: 0.25 },
        { name: "filePath", weight: 0.15 },
      ],
      threshold: 0.35,
      includeScore: true,
      minMatchCharLength: 2,
      ignoreLocation: true,
    });
  }

  search(query: string, limit: number): ScoredChunk[] {
    const results: ScoredChunk[] = [];
    for (const variant of buildQueryVariants(query)) {
      for (const hit of this.fuse.search(variant, { limit })) {
        // Fuse scores are 0 = perfect … 1 = none; invert to relevance.
        results.push({ ...hit.item, relevance: 1 - (hit.score ?? 0) });
      }
    }
    return results.sort((a, b) => b.relevance - a.relevance).slice(0, limit);
  }
}

/**
 * A quoted query searches as one phrase; otherwise search the full query
 * plus each significant word for OR-like recall.
 */
function buildQueryVariants(query: string): string[] {
  const trimmed = query.trim();
  const quoted =
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"));
  if (quoted) return [trimmed.slice(1, -1)];

  const words = trimmed.split(/\s+/).filter((w) => w.length >= 2);
  if (words.length <= 1) return [trimmed];
  return [trimmed, ...words];
}
