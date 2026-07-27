import type { ToolContext } from "./context.js";
import { finalizeOutput } from "../security/redact.js";

const MAX_PATTERN_LENGTH = 256;
const MAX_MATCHES_PER_FILE = 5;
const MAX_TOTAL_MATCHES = 100;
const MAX_FILES_IN_OUTPUT = 20;
const MAX_SCANNED_LINE_LENGTH = 4000;
const SCAN_DEADLINE_MS = 10_000;
const CONTEXT_LINES = 2;

interface FileMatches {
  filePath: string;
  matches: Array<{
    line: number;
    contextStart: number;
    context: string[];
  }>;
  extraMatches: number;
}

export async function searchCode(
  ctx: ToolContext,
  args: { repository_path: string; query: string; file_pattern?: string },
): Promise<string> {
  const { gitService, fileService, config } = ctx;
  const repoPath = await gitService.resolveRepository(args.repository_path);
  const query = args.query;
  if (!query || !query.trim()) throw new Error("query must not be empty.");
  if (query.length > MAX_PATTERN_LENGTH) {
    throw new Error(`query is too long (max ${MAX_PATTERN_LENGTH} characters).`);
  }

  let regex: RegExp;
  let treatedAsLiteral = false;
  try {
    // No global flag: a fresh test per line, no lastIndex state to carry over.
    regex = new RegExp(query, "i");
  } catch {
    regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    treatedAsLiteral = true;
  }

  const allFiles = (await gitService.listFiles(repoPath)).filter((f) =>
    fileService.isTextCandidate(f),
  );
  const files = fileService.filterByPattern(allFiles, args.file_pattern);

  if (files.length === 0) {
    return `No git-visible text files found in ${repoPath}${
      args.file_pattern ? ` matching pattern "${args.file_pattern}"` : ""
    }.`;
  }

  const deadline = Date.now() + SCAN_DEADLINE_MS;
  const results: FileMatches[] = [];
  let totalMatches = 0;
  let scannedFiles = 0;
  let skippedFiles = 0;
  let stoppedEarly: "matches" | "time" | null = null;

  outer: for (const relativePath of files) {
    if (Date.now() > deadline) {
      stoppedEarly = "time";
      break;
    }
    const read = await fileService.readTextFile(repoPath, relativePath);
    if (!read.ok) {
      skippedFiles++;
      continue;
    }
    scannedFiles++;

    const lines = read.content.split("\n");
    const fileResult: FileMatches = {
      filePath: relativePath,
      matches: [],
      extraMatches: 0,
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.length > MAX_SCANNED_LINE_LENGTH) continue;
      if (!regex.test(line)) continue;

      if (fileResult.matches.length < MAX_MATCHES_PER_FILE) {
        const contextStart = Math.max(0, i - CONTEXT_LINES);
        const contextEnd = Math.min(lines.length, i + CONTEXT_LINES + 1);
        fileResult.matches.push({
          line: i + 1,
          contextStart: contextStart + 1,
          context: lines.slice(contextStart, contextEnd),
        });
      } else {
        fileResult.extraMatches++;
      }

      totalMatches++;
      if (totalMatches >= MAX_TOTAL_MATCHES) {
        if (fileResult.matches.length > 0) results.push(fileResult);
        stoppedEarly = "matches";
        break outer;
      }
    }

    if (fileResult.matches.length > 0) {
      results.push(fileResult);
    }
  }

  if (results.length === 0) {
    return [
      `No matches for "${query}" in ${repoPath}`,
      args.file_pattern ? ` (pattern: "${args.file_pattern}")` : "",
      ` — scanned ${scannedFiles} git-visible text files.`,
    ].join("");
  }

  const output: string[] = [];
  output.push(`# Code search results for "${query}"\n`);
  if (treatedAsLiteral) {
    output.push(
      "*The query was not a valid regular expression and was searched as literal text.*\n",
    );
  }
  output.push(
    `${totalMatches} match(es) across ${results.length} file(s); scanned ${scannedFiles} of ${files.length} git-visible text files` +
      (skippedFiles > 0 ? ` (${skippedFiles} skipped: binary/too large)` : "") +
      ".\n",
  );
  if (stoppedEarly === "matches") {
    output.push(
      `*Stopped after ${MAX_TOTAL_MATCHES} matches — narrow the query or add a file_pattern to see the rest.*\n`,
    );
  } else if (stoppedEarly === "time") {
    output.push(
      "*Search hit the time limit before scanning every file — narrow the query or add a file_pattern.*\n",
    );
  }

  for (const result of results.slice(0, MAX_FILES_IN_OUTPUT)) {
    output.push(`## ${result.filePath}\n`);
    for (const match of result.matches) {
      output.push(`**Line ${match.line}:**`);
      output.push("```");
      match.context.forEach((contextLine, i) => {
        const lineNumber = match.contextStart + i;
        const marker = lineNumber === match.line ? ">" : " ";
        output.push(`${marker} ${lineNumber}: ${contextLine}`);
      });
      output.push("```");
    }
    if (result.extraMatches > 0) {
      output.push(`*+${result.extraMatches} more match(es) in this file.*`);
    }
    output.push("");
  }
  if (results.length > MAX_FILES_IN_OUTPUT) {
    output.push(
      `*Results from ${results.length - MAX_FILES_IN_OUTPUT} more file(s) omitted:*`,
    );
    for (const result of results.slice(MAX_FILES_IN_OUTPUT)) {
      output.push(`- ${result.filePath} (${result.matches.length + result.extraMatches} matches)`);
    }
  }

  return finalizeOutput(output.join("\n"), config.redactSecrets);
}
