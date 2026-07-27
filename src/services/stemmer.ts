/**
 * Porter stemmer (M.F. Porter, 1980) — reduces English words to a common
 * stem so "caching"/"cached"/"caches" all match. Implemented from the paper
 * rather than pulled in as a dependency: it's small, deterministic, and this
 * project treats every dependency as audit surface.
 */

const VOWELS = "aeiou";

function isConsonant(word: string, i: number): boolean {
  const ch = word[i];
  if (VOWELS.includes(ch)) return false;
  if (ch === "y") return i === 0 ? true : !isConsonant(word, i - 1);
  return true;
}

/** m in the paper: the number of VC sequences in [C](VC)^m[V]. */
function measure(stem: string): number {
  let m = 0;
  let i = 0;
  const n = stem.length;
  while (i < n && isConsonant(stem, i)) i++;
  while (i < n) {
    while (i < n && !isConsonant(stem, i)) i++;
    if (i >= n) break;
    while (i < n && isConsonant(stem, i)) i++;
    m++;
  }
  return m;
}

function containsVowel(stem: string): boolean {
  for (let i = 0; i < stem.length; i++) {
    if (!isConsonant(stem, i)) return true;
  }
  return false;
}

function endsDoubleConsonant(word: string): boolean {
  const n = word.length;
  return (
    n >= 2 && word[n - 1] === word[n - 2] && isConsonant(word, n - 1)
  );
}

/** *o in the paper: stem ends cvc where the final c is not w, x, or y. */
function endsCvc(word: string): boolean {
  const n = word.length;
  return (
    n >= 3 &&
    isConsonant(word, n - 3) &&
    !isConsonant(word, n - 2) &&
    isConsonant(word, n - 1) &&
    !"wxy".includes(word[n - 1])
  );
}

type Rule = [suffix: string, replacement: string];

/** Longest suffix first, so e.g. "ization" wins over "ation". */
const bySuffixLength = (a: Rule, b: Rule) => b[0].length - a[0].length;

const STEP2_RULES: Rule[] = (
  [
    ["ational", "ate"],
    ["tional", "tion"],
    ["enci", "ence"],
    ["anci", "ance"],
    ["izer", "ize"],
    ["abli", "able"],
    ["alli", "al"],
    ["entli", "ent"],
    ["eli", "e"],
    ["ousli", "ous"],
    ["ization", "ize"],
    ["ation", "ate"],
    ["ator", "ate"],
    ["alism", "al"],
    ["iveness", "ive"],
    ["fulness", "ful"],
    ["ousness", "ous"],
    ["aliti", "al"],
    ["iviti", "ive"],
    ["biliti", "ble"],
    ["logi", "log"],
  ] as Rule[]
).sort(bySuffixLength);

const STEP3_RULES: Rule[] = (
  [
    ["icate", "ic"],
    ["ative", ""],
    ["alize", "al"],
    ["iciti", "ic"],
    ["ical", "ic"],
    ["ful", ""],
    ["ness", ""],
  ] as Rule[]
).sort(bySuffixLength);

const STEP4_SUFFIXES = [
  "al", "ance", "ence", "er", "ic", "able", "ible", "ant", "ement",
  "ment", "ent", "ion", "ou", "ism", "ate", "iti", "ous", "ive", "ize",
].sort((a, b) => b.length - a.length);

/**
 * In Porter, the longest matching suffix selects the rule; if its condition
 * fails, the step does nothing (no fallthrough to shorter suffixes).
 */
function applyRules(word: string, rules: Rule[]): string {
  for (const [suffix, replacement] of rules) {
    if (!word.endsWith(suffix)) continue;
    const stem = word.slice(0, -suffix.length);
    return measure(stem) > 0 ? stem + replacement : word;
  }
  return word;
}

export function stem(input: string): string {
  let word = input;
  if (word.length <= 2 || !/^[a-z]+$/.test(word)) return word;

  // Step 1a — plurals.
  if (word.endsWith("sses")) word = word.slice(0, -2);
  else if (word.endsWith("ies")) word = word.slice(0, -2);
  else if (word.endsWith("ss")) {
    // unchanged
  } else if (word.endsWith("s")) word = word.slice(0, -1);

  // Step 1b — -eed, -ed, -ing.
  let step1bFired = false;
  if (word.endsWith("eed")) {
    if (measure(word.slice(0, -3)) > 0) word = word.slice(0, -1);
  } else if (word.endsWith("ed") && containsVowel(word.slice(0, -2))) {
    word = word.slice(0, -2);
    step1bFired = true;
  } else if (word.endsWith("ing") && containsVowel(word.slice(0, -3))) {
    word = word.slice(0, -3);
    step1bFired = true;
  }
  if (step1bFired) {
    if (word.endsWith("at") || word.endsWith("bl") || word.endsWith("iz")) {
      word += "e";
    } else if (endsDoubleConsonant(word) && !"lsz".includes(word[word.length - 1])) {
      word = word.slice(0, -1);
    } else if (measure(word) === 1 && endsCvc(word)) {
      word += "e";
    }
  }

  // Step 1c — y → i when the stem contains a vowel.
  if (word.endsWith("y") && containsVowel(word.slice(0, -1))) {
    word = word.slice(0, -1) + "i";
  }

  // Steps 2 & 3 — suffix normalization (m > 0).
  word = applyRules(word, STEP2_RULES);
  word = applyRules(word, STEP3_RULES);

  // Step 4 — drop residual suffixes (m > 1).
  for (const suffix of STEP4_SUFFIXES) {
    if (!word.endsWith(suffix)) continue;
    const stemPart = word.slice(0, -suffix.length);
    if (measure(stemPart) > 1) {
      if (suffix === "ion" && !/[st]$/.test(stemPart)) break;
      word = stemPart;
    }
    break;
  }

  // Step 5a — drop final e.
  if (word.endsWith("e")) {
    const stemPart = word.slice(0, -1);
    const m = measure(stemPart);
    if (m > 1 || (m === 1 && !endsCvc(stemPart))) word = stemPart;
  }

  // Step 5b — -ll → -l (m > 1).
  if (
    measure(word) > 1 &&
    endsDoubleConsonant(word) &&
    word.endsWith("l")
  ) {
    word = word.slice(0, -1);
  }

  return word;
}
