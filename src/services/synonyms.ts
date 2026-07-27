import { stem } from "./stemmer.js";

/**
 * Curated synonym groups for software documentation and code. Deliberately
 * small, deterministic, and auditable — this is the "semantic" layer, and
 * anyone can read exactly what it does. Multi-word entries are valid as
 * expansion targets (their words are added individually); only single-word
 * entries act as lookup keys. Groups may overlap; lookups take the union.
 *
 * Expanded terms are weighted well below literal query terms (see
 * tokenize.ts), so a fuzzy synonym can surface a result but never outrank
 * an exact match.
 */
const SYNONYM_GROUPS: string[][] = [
  ["auth", "authentication", "authenticate", "login", "signin", "sso", "oauth", "session"],
  ["authorization", "permission", "role", "rbac", "acl"],
  ["secret", "credential", "token", "password", "apikey"],
  ["throttle", "rate limit", "ratelimit", "backoff"],
  ["retry", "reattempt", "backoff"],
  ["config", "configuration", "settings", "options", "preferences", "parameters"],
  ["setup", "install", "installation", "bootstrap"],
  ["create", "add", "insert"],
  ["delete", "remove", "destroy", "drop", "purge"],
  ["update", "modify", "edit", "change", "mutate", "patch"],
  ["fetch", "retrieve", "load", "download"],
  ["error", "exception", "failure", "fault", "crash", "panic"],
  ["test", "spec", "unittest"],
  ["folder", "directory", "dir"],
  ["environment", "env"],
  ["database", "db", "datastore", "storage"],
  ["user", "account"],
  ["start", "launch", "boot", "init", "initialize", "startup"],
  ["stop", "shutdown", "terminate", "exit", "halt"],
  ["doc", "docs", "documentation", "readme", "guide", "manual"],
  ["dependency", "package", "module", "library"],
  ["deploy", "deployment", "release", "publish", "ship"],
  ["build", "compile", "bundle", "transpile"],
  ["encrypt", "encryption", "cipher", "crypto"],
  ["hash", "digest", "checksum", "fingerprint"],
  ["middleware", "interceptor"],
  ["subscribe", "listener", "observer", "event handler"],
  ["timeout", "deadline", "ttl", "expiry", "expiration", "expire"],
  ["validate", "verify", "sanitize"],
  ["cache", "memoize"],
  ["schedule", "cron", "timer", "interval"],
  ["search", "query", "find", "lookup"],
  ["block", "deny", "forbid", "prevent", "disable", "guard"],
  ["redact", "scrub", "mask", "censor"],
  ["chunk", "section", "segment", "split"],
  ["repository", "repo"],
  ["commit", "revision", "changeset"],
  ["ignore", "exclude", "skip"],
  ["glob", "pattern", "wildcard"],
];

/** stemmed single word → stemmed expansion tokens from all its groups. */
const LOOKUP: Map<string, Set<string>> = buildLookup();

function buildLookup(): Map<string, Set<string>> {
  const lookup = new Map<string, Set<string>>();
  for (const group of SYNONYM_GROUPS) {
    const memberTokens = group.map((entry) =>
      entry.split(/\s+/).map((w) => stem(w.toLowerCase())),
    );
    group.forEach((entry, i) => {
      if (memberTokens[i].length !== 1) return; // multi-word: target only
      const key = memberTokens[i][0];
      let set = lookup.get(key);
      if (!set) {
        set = new Set();
        lookup.set(key, set);
      }
      for (const tokens of memberTokens) {
        for (const token of tokens) {
          if (token !== key) set.add(token);
        }
      }
    });
  }
  return lookup;
}

/** Expansion tokens for an already-stemmed query term (empty if unknown). */
export function expandTerm(stemmedTerm: string): string[] {
  const set = LOOKUP.get(stemmedTerm);
  return set ? [...set] : [];
}
