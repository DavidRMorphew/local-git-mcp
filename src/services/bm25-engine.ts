import type { IndexedChunk, ScoredChunk, SearchEngine } from "./search-types.js";
import { tokenizeDoc, tokenizeQuery } from "./tokenize.js";

/**
 * BM25 ranking (Okapi BM25, the ranker behind most real search engines)
 * over chunk text with light field boosts for titles and file paths.
 * Zero dependencies; combined with identifier-aware tokenization, stemming,
 * and synonym expansion (see tokenize.ts) this is the default engine.
 */

const K1 = 1.2;
const B = 0.75;
const TITLE_BOOST = 2.0;
const PATH_BOOST = 1.5;

export class Bm25Engine implements SearchEngine {
  private readonly chunks: IndexedChunk[];
  /** term → (chunk index → weighted term frequency) */
  private readonly postings = new Map<string, Map<number, number>>();
  private readonly docLengths: number[] = [];
  private avgDocLength = 0;

  constructor(chunks: IndexedChunk[]) {
    this.chunks = chunks;
    let totalLength = 0;

    chunks.forEach((chunk, docId) => {
      const tf = new Map<string, number>();
      let length = 0;
      const bump = (term: string, weight: number) => {
        tf.set(term, (tf.get(term) ?? 0) + weight);
        length += weight;
      };

      for (const term of tokenizeDoc(chunk.text)) bump(term, 1);
      // For code chunks the title is just the path — don't double-boost.
      if (chunk.title !== chunk.filePath) {
        for (const term of tokenizeDoc(chunk.title)) bump(term, TITLE_BOOST);
      }
      for (const term of tokenizeDoc(chunk.filePath)) bump(term, PATH_BOOST);

      for (const [term, freq] of tf) {
        let posting = this.postings.get(term);
        if (!posting) {
          posting = new Map();
          this.postings.set(term, posting);
        }
        posting.set(docId, freq);
      }
      this.docLengths.push(length);
      totalLength += length;
    });

    this.avgDocLength = chunks.length > 0 ? totalLength / chunks.length : 0;
  }

  search(query: string, limit: number): ScoredChunk[] {
    const { terms, phrase } = tokenizeQuery(query);
    if (terms.length === 0 || this.chunks.length === 0) return [];

    const scores = new Map<number, number>();
    const totalDocs = this.chunks.length;

    for (const { term, weight } of terms) {
      const posting = this.postings.get(term);
      if (!posting) continue;
      const df = posting.size;
      const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
      for (const [docId, tf] of posting) {
        const norm =
          1 - B + (B * this.docLengths[docId]) / (this.avgDocLength || 1);
        const contribution =
          weight * idf * ((tf * (K1 + 1)) / (tf + K1 * norm));
        scores.set(docId, (scores.get(docId) ?? 0) + contribution);
      }
    }
    if (scores.size === 0) return [];

    let ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);

    if (phrase) {
      const needle = phrase.toLowerCase();
      ranked = ranked.filter(([docId]) =>
        this.chunks[docId].text.toLowerCase().includes(needle),
      );
    }

    const maxScore = ranked[0]?.[1] ?? 0;
    if (maxScore <= 0) return [];

    return ranked.slice(0, limit).map(([docId, score]) => ({
      ...this.chunks[docId],
      relevance: score / maxScore,
    }));
  }
}
