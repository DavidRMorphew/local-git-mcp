import type {
  IndexedChunk,
  IndexMetadata,
  ScoredChunk,
  SearchEngine,
  SearchEngineKind,
} from "./search-types.js";
import { Bm25Engine } from "./bm25-engine.js";
import { FuseEngine } from "./fuse-engine.js";
import type { IndexState } from "./git-service.js";

export type { IndexedChunk, IndexMetadata, ScoredChunk } from "./search-types.js";

interface RepoIndex {
  engine: SearchEngine;
  stateKey: string;
  builtAt: number;
  metadata: IndexMetadata;
}

/** How long a cached index of a dirty working tree stays fresh. */
const DIRTY_TTL_MS = 60_000;
const MAX_CHUNKS_PER_FILE_IN_RESULTS = 2;

export function createEngine(
  kind: SearchEngineKind,
  chunks: IndexedChunk[],
): SearchEngine {
  return kind === "fuse" ? new FuseEngine(chunks) : new Bm25Engine(chunks);
}

export class SearchService {
  private readonly indexes = new Map<string, RepoIndex>();

  constructor(private readonly engineKind: SearchEngineKind = "bm25") {}

  /**
   * An index is reused as long as the repository fingerprint (HEAD + status)
   * is unchanged. Dirty working trees additionally expire after a short TTL,
   * because edits to an already-modified file don't change the fingerprint.
   */
  needsRebuild(repoPath: string, state: IndexState): boolean {
    const index = this.indexes.get(repoPath);
    if (!index || index.stateKey !== state.key) return true;
    if (state.dirty && Date.now() - index.builtAt > DIRTY_TTL_MS) return true;
    return false;
  }

  buildIndex(
    repoPath: string,
    chunks: IndexedChunk[],
    state: IndexState,
    metadata: IndexMetadata,
  ): void {
    this.indexes.set(repoPath, {
      engine: createEngine(this.engineKind, chunks),
      stateKey: state.key,
      builtAt: Date.now(),
      metadata,
    });
  }

  getMetadata(repoPath: string): IndexMetadata | undefined {
    return this.indexes.get(repoPath)?.metadata;
  }

  search(repoPath: string, query: string, limit = 10): ScoredChunk[] {
    const index = this.indexes.get(repoPath);
    if (!index) {
      throw new Error(`No search index found for repository: ${repoPath}`);
    }
    return dedupe(index.engine.search(query, limit * 3)).slice(0, limit);
  }

  clearIndex(repoPath: string): void {
    this.indexes.delete(repoPath);
  }
}

/**
 * Keep the best-scoring occurrence of each chunk and at most a couple of
 * chunks per file, so one file can't crowd out every other result.
 */
function dedupe(results: ScoredChunk[]): ScoredChunk[] {
  const sorted = [...results].sort((a, b) => b.relevance - a.relevance);
  const seenChunks = new Set<string>();
  const perFile = new Map<string, number>();
  const kept: ScoredChunk[] = [];

  for (const result of sorted) {
    const chunkKey = `${result.filePath}:${result.startLine}`;
    if (seenChunks.has(chunkKey)) continue;
    const fileCount = perFile.get(result.filePath) ?? 0;
    if (fileCount >= MAX_CHUNKS_PER_FILE_IN_RESULTS) continue;
    seenChunks.add(chunkKey);
    perFile.set(result.filePath, fileCount + 1);
    kept.push(result);
  }
  return kept;
}
