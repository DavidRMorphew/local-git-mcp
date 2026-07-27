import type { FileKind } from "./file-service.js";

export interface IndexedChunk {
  /** Repo-relative file path. */
  filePath: string;
  /** Document title (front matter title or file path). */
  title: string;
  text: string;
  startLine: number;
  endLine: number;
  type: FileKind;
}

export interface ScoredChunk extends IndexedChunk {
  /** Normalized 0..1, higher is better (1 = best result of this query). */
  relevance: number;
}

export interface SearchEngine {
  search(query: string, limit: number): ScoredChunk[];
}

export type SearchEngineKind = "bm25" | "fuse";

export interface IndexMetadata {
  fileCount: number;
  chunkCount: number;
  skippedFiles: number;
  truncated: boolean;
}
