export interface RedactionResult {
  text: string;
  redactions: number;
}

interface TokenPattern {
  name: string;
  re: RegExp;
}

/**
 * High-confidence secret formats. These are structural (issuer-prefixed or
 * framed) so false positives are rare; when in doubt we prefer redacting.
 * Order matters: multi-line frames (private keys) run before token patterns.
 */
const TOKEN_PATTERNS: TokenPattern[] = [
  {
    name: "private-key",
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----|$)/g,
  },
  {
    name: "github-token",
    re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{22,255})\b/g,
  },
  { name: "gitlab-token", re: /\bglpat-[A-Za-z0-9_-]{20,}\b/g },
  {
    name: "aws-access-key-id",
    re: /\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/g,
  },
  { name: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: "slack-token", re: /\bxox[baprse]-[A-Za-z0-9-]{10,}\b/g },
  { name: "stripe-key", re: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { name: "npm-token", re: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { name: "sendgrid-key", re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g },
  { name: "api-key", re: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  {
    name: "jwt",
    re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  },
];

/**
 * `password = "..."` style assignments. Lower confidence than the token
 * patterns, so template placeholders (${VAR}, {{var}}, <your-key>, %(var)s)
 * are left alone and only the value is masked, keeping the line readable.
 */
const ASSIGNMENT_RE =
  /\b(api[_-]?key|apikey|access[_-]?key|secret[_-]?key|client[_-]?secret|secret|token|password|passwd|pwd)\b(\s*(?:[:=]|=>)\s*)(["'])([^"'\r\n]{8,256})\3/gi;

const PLACEHOLDER_RE = /^(\$\{|\{\{|<|%\(|\$[A-Z_]|process\.env|os\.environ|x{4,}$|\*{4,}$|\.{4,}$)/i;

/** user:password@ inside URLs (git remotes, connection strings). */
const URL_CREDENTIALS_RE =
  /\b([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]{1,128}):([^/\s@]{1,256})@/gi;

export function redactSecrets(input: string): RedactionResult {
  let text = input;
  let redactions = 0;

  text = text.replace(URL_CREDENTIALS_RE, (_match, scheme: string, user: string) => {
    redactions++;
    return `${scheme}${user}:[REDACTED:url-credential]@`;
  });

  for (const { name, re } of TOKEN_PATTERNS) {
    text = text.replace(re, () => {
      redactions++;
      return `[REDACTED:${name}]`;
    });
  }

  text = text.replace(
    ASSIGNMENT_RE,
    (match, key: string, sep: string, quote: string, value: string) => {
      if (PLACEHOLDER_RE.test(value.trim())) return match;
      if (value.includes("[REDACTED:")) return match;
      redactions++;
      return `${key}${sep}${quote}[REDACTED:credential]${quote}`;
    },
  );

  return { text, redactions };
}

/**
 * Apply redaction (when enabled) and append a transparency note so the
 * assistant knows content was withheld rather than missing.
 */
export function finalizeOutput(text: string, redactEnabled: boolean): string {
  if (!redactEnabled) return text;
  const { text: redacted, redactions } = redactSecrets(text);
  if (redactions === 0) return redacted;
  return (
    redacted +
    `\n\n> Note: ${redactions} potential secret${redactions === 1 ? " was" : "s were"} redacted from this output by local-git-mcp.`
  );
}
