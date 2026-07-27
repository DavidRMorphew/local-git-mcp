import { describe, expect, it } from "vitest";
import { stem } from "../src/services/stemmer.js";

// Canonical input → output pairs from the published Porter test vocabulary.
const CASES: Array<[string, string]> = [
  ["caresses", "caress"],
  ["ponies", "poni"],
  ["ties", "ti"],
  ["caress", "caress"],
  ["cats", "cat"],
  ["feed", "feed"],
  ["agreed", "agre"],
  ["plastered", "plaster"],
  ["bled", "bled"],
  ["motoring", "motor"],
  ["sing", "sing"],
  ["conflated", "conflat"],
  ["troubled", "troubl"],
  ["sized", "size"],
  ["hopping", "hop"],
  ["falling", "fall"],
  ["hissing", "hiss"],
  ["filing", "file"],
  ["failing", "fail"],
  ["happy", "happi"],
  ["sky", "sky"],
  ["relational", "relat"],
  ["conditional", "condit"],
  ["generalization", "gener"],
  ["oscillators", "oscil"],
];

describe("Porter stemmer", () => {
  it.each(CASES)("%s → %s", (input, expected) => {
    expect(stem(input)).toBe(expected);
  });

  it("maps inflection families to a single stem", () => {
    expect(new Set(["caching", "cached", "caches", "cache"].map(stem)).size).toBe(1);
    expect(new Set(["retry", "retries", "retried"].map(stem)).size).toBe(1);
    expect(
      new Set(["authentication", "authenticate", "authentic"].map(stem)).size,
    ).toBe(1);
    expect(new Set(["validate", "validation", "validating"].map(stem)).size).toBe(1);
  });

  it("leaves short words and non-alphabetic tokens untouched", () => {
    expect(stem("db")).toBe("db");
    expect(stem("go")).toBe("go");
    expect(stem("sha256")).toBe("sha256");
    expect(stem("x")).toBe("x");
  });
});
