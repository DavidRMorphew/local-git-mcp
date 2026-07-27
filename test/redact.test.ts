import { describe, expect, it } from "vitest";
import { finalizeOutput, redactSecrets } from "../src/security/redact.js";

// Fake credentials are assembled at runtime so no real-looking secret ever
// sits in this repository's source.
const fake = (prefix: string, char: string, count: number) =>
  prefix + char.repeat(count);

describe("redactSecrets", () => {
  it("redacts GitHub tokens", () => {
    const { text, redactions } = redactSecrets(
      `token = ${fake("ghp_", "a", 36)}`,
    );
    expect(text).toContain("[REDACTED:github-token]");
    expect(text).not.toContain(fake("ghp_", "a", 36));
    expect(redactions).toBe(1);
  });

  it("redacts fine-grained GitHub PATs", () => {
    const { text } = redactSecrets(fake("github_pat_", "B", 30));
    expect(text).toContain("[REDACTED:github-token]");
  });

  it("redacts AWS access key IDs", () => {
    const { text } = redactSecrets(`aws_key: ${fake("AKIA", "Q", 16)}`);
    expect(text).toContain("[REDACTED:aws-access-key-id]");
  });

  it("redacts private key blocks including the body", () => {
    const key = `-----BEGIN RSA PRIVATE KEY-----\n${fake("", "M", 64)}\n-----END RSA PRIVATE KEY-----`;
    const { text } = redactSecrets(`before\n${key}\nafter`);
    expect(text).toContain("[REDACTED:private-key]");
    expect(text).not.toContain(fake("", "M", 64));
    expect(text).toContain("before");
    expect(text).toContain("after");
  });

  it("redacts an unterminated private key block to the end of input", () => {
    const { text } = redactSecrets(
      `-----BEGIN PRIVATE KEY-----\n${fake("", "M", 40)}`,
    );
    expect(text).not.toContain(fake("", "M", 40));
  });

  it("redacts JWTs", () => {
    const jwt = `eyJ${fake("", "h", 12)}.eyJ${fake("", "p", 12)}.${fake("", "s", 12)}`;
    const { text } = redactSecrets(jwt);
    expect(text).toContain("[REDACTED:jwt]");
  });

  it("redacts slack and stripe tokens", () => {
    const { text, redactions } = redactSecrets(
      `${fake("xoxb-", "1", 24)} and ${fake("sk_live_", "z", 24)}`,
    );
    expect(text).toContain("[REDACTED:slack-token]");
    expect(text).toContain("[REDACTED:stripe-key]");
    expect(redactions).toBe(2);
  });

  it("redacts quoted credential assignments but keeps the key name", () => {
    const { text } = redactSecrets(`password = "hunter2hunter2"`);
    expect(text).toContain(`password = "[REDACTED:credential]"`);
  });

  it("leaves template placeholders alone", () => {
    const input = `api_key: "\${MY_API_KEY}"`;
    const { text, redactions } = redactSecrets(input);
    expect(text).toBe(input);
    expect(redactions).toBe(0);
  });

  it("redacts credentials embedded in URLs, keeping the URL readable", () => {
    const { text } = redactSecrets(
      "origin https://deploy:s3cr3tt0ken@github.com/org/repo.git",
    );
    expect(text).toContain("https://deploy:[REDACTED:url-credential]@github.com/org/repo.git");
    expect(text).not.toContain("s3cr3tt0ken");
  });

  it("does not touch ordinary prose and code", () => {
    const input = [
      "The quick brown fox jumps over the lazy dog.",
      'const skill = "programming"; // sk- prefix in a word is fine',
      "function tokenize(input: string) {}",
      "password rules: at least 12 characters",
    ].join("\n");
    const { text, redactions } = redactSecrets(input);
    expect(text).toBe(input);
    expect(redactions).toBe(0);
  });
});

describe("finalizeOutput", () => {
  it("appends a note when something was redacted", () => {
    const out = finalizeOutput(`x = "${fake("ghp_", "c", 36)}"`, true);
    expect(out).toContain("[REDACTED:github-token]");
    expect(out).toMatch(/1 potential secret was redacted/);
  });

  it("adds no note when nothing was redacted", () => {
    expect(finalizeOutput("clean text", true)).toBe("clean text");
  });

  it("passes text through untouched when redaction is disabled", () => {
    const input = `x = ${fake("ghp_", "d", 36)}`;
    expect(finalizeOutput(input, false)).toBe(input);
  });
});
