import type { ToolContext } from "./context.js";
import { finalizeOutput } from "../security/redact.js";

const MAX_FILES = 5;
const MAX_CHARS_PER_FILE = 15_000;
const MAX_TOTAL_CHARS = 40_000;
const MAX_LISTED_EXTRA_FILES = 30;

export async function fetchDocumentation(
  ctx: ToolContext,
  args: { repository_path: string },
): Promise<string> {
  const { gitService, fileService, config } = ctx;
  const repoPath = await gitService.resolveRepository(args.repository_path);
  const info = await gitService.getRepositoryInfo(repoPath);

  const allFiles = await gitService.listFiles(repoPath);
  const docFiles = fileService.prioritizeDocumentation(
    allFiles.filter(
      (f) => fileService.isDocumentationFile(f) && fileService.isTextCandidate(f),
    ),
  );

  if (docFiles.length === 0) {
    return `No documentation files found in ${repoPath} (searched README*, docs/, *.md and similar among git-visible files).`;
  }

  const output: string[] = [];
  output.push(`# Documentation for ${repoPath}\n`);
  output.push(`**Branch:** ${info.currentBranch}`);
  if (info.remoteUrl) output.push(`**Remote:** ${info.remoteUrl}`);
  output.push(`**Working tree:** ${info.isClean ? "clean" : "has uncommitted changes"}\n`);

  let totalChars = 0;
  let included = 0;
  const skipped: string[] = [];

  for (const relativePath of docFiles) {
    if (included >= MAX_FILES || totalChars >= MAX_TOTAL_CHARS) break;

    const result = await fileService.readTextFile(repoPath, relativePath);
    if (!result.ok) {
      skipped.push(`${relativePath} (${result.reason})`);
      continue;
    }

    const { title, body } = fileService.parseFrontMatter(result.content);
    const budget = Math.min(MAX_CHARS_PER_FILE, MAX_TOTAL_CHARS - totalChars);
    const truncated = body.length > budget;
    const text = truncated ? body.slice(0, budget) : body;

    output.push(`## ${relativePath}\n`);
    if (title) output.push(`**Title:** ${title}\n`);
    output.push(text.trim());
    if (truncated) {
      output.push(
        `\n*[Truncated — use fetch_file with file_path "${relativePath}" to read the rest.]*`,
      );
    }
    output.push("\n---\n");

    totalChars += text.length;
    included++;
  }

  const remaining = docFiles.slice(included + skipped.length);
  if (remaining.length > 0) {
    output.push(`### ${remaining.length} more documentation file(s)\n`);
    output.push(
      "Fetch any of these with the fetch_file tool:",
    );
    for (const f of remaining.slice(0, MAX_LISTED_EXTRA_FILES)) {
      output.push(`- ${f}`);
    }
    if (remaining.length > MAX_LISTED_EXTRA_FILES) {
      output.push(`- …and ${remaining.length - MAX_LISTED_EXTRA_FILES} more`);
    }
  }
  if (skipped.length > 0) {
    output.push(`\n*Skipped (binary or over size limit): ${skipped.join(", ")}*`);
  }

  return finalizeOutput(output.join("\n"), config.redactSecrets);
}
