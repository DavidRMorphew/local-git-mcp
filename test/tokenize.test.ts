import { describe, expect, it } from "vitest";
import { tokenizeDoc, tokenizeQuery } from "../src/services/tokenize.js";

describe("tokenizeDoc", () => {
  it("splits camelCase identifiers and keeps the compound", () => {
    const tokens = tokenizeDoc("function handleLogin() {}");
    expect(tokens).toContain("handlelogin");
    expect(tokens).toContain("handl"); // stemmed part
    expect(tokens).toContain("login");
  });

  it("splits SCREAMING_SNAKE_CASE and acronym boundaries", () => {
    const tokens = tokenizeDoc("MAX_RETRY_COUNT HTTPServer parseJSONResponse");
    expect(tokens).toContain("max_retry_count");
    expect(tokens).toContain("retri"); // retry, stemmed
    expect(tokens).toContain("http");
    expect(tokens).toContain("server");
    expect(tokens).toContain("json");
    expect(tokens).toContain("respons");
  });

  it("stems plain words and drops stopwords", () => {
    const tokens = tokenizeDoc("the caches are validated for the users");
    expect(tokens).toContain("cach");
    expect(tokens).toContain("valid");
    expect(tokens).toContain("user");
    expect(tokens).not.toContain("the");
    expect(tokens).not.toContain("for");
  });

  it("keeps useful numbers", () => {
    expect(tokenizeDoc("returns HTTP 429 on throttle")).toContain("429");
  });
});

describe("tokenizeQuery", () => {
  it("weights literal terms above identifier parts and synonyms", () => {
    const { terms } = tokenizeQuery("handleLogin throttle");
    const weight = (t: string) => terms.find((x) => x.term === t)?.weight;

    expect(weight("handlelogin")).toBe(1.0);
    expect(weight("login")).toBe(0.7); // part of the compound
    expect(weight("throttl")).toBe(1.0);
    expect(weight("ratelimit")).toBe(0.4); // synonym expansion
  });

  it("expands synonyms across word families", () => {
    const { terms } = tokenizeQuery("scrub");
    const termNames = terms.map((t) => t.term);
    expect(termNames).toContain("redact");
    expect(termNames).toContain("mask");
  });

  it("treats quoted queries as phrases", () => {
    const { phrase, terms } = tokenizeQuery('"rate limit"');
    expect(phrase).toBe("rate limit");
    expect(terms.map((t) => t.term)).toContain("rate");
  });

  it("returns no phrase for unquoted queries", () => {
    expect(tokenizeQuery("rate limit").phrase).toBeNull();
  });
});
