import { stem } from "./stemmer.js";
import { expandTerm } from "./synonyms.js";

export interface QueryTerm {
  term: string;
  /** 1.0 = literal query term, lower = derived (identifier part, synonym). */
  weight: number;
}

export interface TokenizedQuery {
  terms: QueryTerm[];
  /** Set when the query was quoted: results must contain this exact phrase. */
  phrase: string | null;
}

const WORD_RE = /[\p{L}\p{N}_$]+/gu;

/** Boundaries inside identifiers: camelCase, ACRONYMCase, letter↔digit. */
const IDENTIFIER_BOUNDARY_RE =
  /(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[\p{L}])(?=[0-9])|(?<=[0-9])(?=[\p{L}])/u;

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "but", "by", "can",
  "do", "does", "for", "from", "has", "have", "how", "i", "if", "in",
  "into", "is", "it", "its", "my", "no", "not", "of", "on", "or", "our",
  "should", "so", "than", "that", "the", "their", "then", "there",
  "these", "they", "this", "to", "was", "we", "were", "what", "when",
  "where", "which", "who", "why", "will", "with", "you", "your",
]);

function splitIdentifier(token: string): string[] {
  return token
    .split(/[_$]+/)
    .flatMap((part) => part.split(IDENTIFIER_BOUNDARY_RE))
    .filter(Boolean);
}

function usable(lower: string): boolean {
  return lower.length >= 2 && !STOPWORDS.has(lower);
}

/**
 * Tokens for indexing a document. Compound identifiers contribute both the
 * whole identifier (exact matches stay precise) and their stemmed parts
 * (so "handleLogin" is findable via "login").
 */
export function tokenizeDoc(text: string): string[] {
  const tokens: string[] = [];
  for (const raw of text.match(WORD_RE) ?? []) {
    const parts = splitIdentifier(raw);
    const lower = raw.toLowerCase();
    if (parts.length > 1) {
      if (usable(lower)) tokens.push(lower);
      for (const part of parts) {
        const p = part.toLowerCase();
        if (usable(p)) tokens.push(stem(p));
      }
    } else if (usable(lower)) {
      tokens.push(stem(lower));
    }
  }
  return tokens;
}

/**
 * Weighted terms for a query: literal words at 1.0, identifier parts at 0.7,
 * curated synonyms at 0.4 — so exact hits always outrank expanded ones.
 */
export function tokenizeQuery(query: string): TokenizedQuery {
  let text = query.trim();
  let phrase: string | null = null;

  const quoted =
    text.length >= 2 &&
    ((text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'")));
  if (quoted) {
    phrase = text.slice(1, -1).trim();
    text = phrase;
  }

  const weights = new Map<string, number>();
  const add = (term: string, weight: number) => {
    const existing = weights.get(term) ?? 0;
    if (weight > existing) weights.set(term, weight);
  };

  for (const raw of text.match(WORD_RE) ?? []) {
    const parts = splitIdentifier(raw);
    const lower = raw.toLowerCase();
    if (parts.length > 1) {
      if (usable(lower)) add(lower, 1.0);
      for (const part of parts) {
        const p = part.toLowerCase();
        if (usable(p)) add(stem(p), 0.7);
      }
    } else if (usable(lower)) {
      const stemmed = stem(lower);
      add(stemmed, 1.0);
      for (const synonym of expandTerm(stemmed)) {
        add(synonym, 0.4);
      }
    }
  }

  return {
    terms: [...weights.entries()].map(([term, weight]) => ({ term, weight })),
    phrase,
  };
}
