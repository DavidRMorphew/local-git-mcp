import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { ToolContext } from "./context.js";
import { finalizeOutput } from "../security/redact.js";

export async function fetchFile(
  ctx: ToolContext,
  args: {
    repository_path: string;
    file_path: string;
    start_line?: number;
    end_line?: number;
  },
): Promise<string> {
  const { gitService, fileService, config } = ctx;
  const repoPath = await gitService.resolveRepository(args.repository_path);

  const filePath = (args.file_path ?? "").trim();
  if (!filePath) throw new Error("file_path must not be empty.");
  if (filePath.includes("\0")) throw new Error("file_path is invalid.");
  if (isAbsolute(filePath)) {
    throw new Error(
      "file_path must be relative to the repository root (e.g. \"src/index.ts\"), not absolute.",
    );
  }

  // Containment check 1: the lexical path must stay inside the repository.
  const fullPath = resolve(repoPath, filePath);
  const relFromRepo = relative(repoPath, fullPath);
  if (relFromRepo.startsWith("..") || relFromRepo === "") {
    throw new Error(`file_path escapes the repository: ${args.file_path}`);
  }
  const normalizedRel = relFromRepo.split(sep).join("/");

  // git internals can contain credentials (remote URLs, hooks) — off limits.
  if (normalizedRel === ".git" || normalizedRel.startsWith(".git/")) {
    throw new Error("Access to the .git directory is not allowed.");
  }

  // Containment check 2: after resolving symlinks the file must still be
  // inside the repository, so a symlink can't smuggle out-of-repo content.
  let realFile: string;
  try {
    realFile = await realpath(fullPath);
  } catch {
    throw new Error(`File not found: ${normalizedRel}`);
  }
  if (realFile !== repoPath && !realFile.startsWith(repoPath + sep)) {
    throw new Error(
      `Refusing to read ${normalizedRel}: it resolves outside the repository (symlink).`,
    );
  }

  // Gitignored files are where secrets live (.env, credentials, key files).
  if (await gitService.isIgnored(repoPath, normalizedRel)) {
    throw new Error(
      `Refusing to read ${normalizedRel}: the file is gitignored. ` +
        "This server only exposes files that are visible to git.",
    );
  }

  const read = await fileService.readTextFile(repoPath, normalizedRel);
  if (!read.ok) {
    const reasons = {
      "too-large": `file exceeds the ${Math.round(config.maxFileBytes / 1024)} KiB size limit`,
      binary: "file appears to be binary",
      unreadable: "file could not be read",
    } as const;
    throw new Error(`Cannot read ${normalizedRel}: ${reasons[read.reason]}.`);
  }

  const lines = read.content.split("\n");
  const totalLines = lines.length;

  let start = args.start_line ?? 1;
  let end = args.end_line ?? totalLines;
  if (start < 1) start = 1;
  if (end > totalLines) end = totalLines;
  if (start > end) {
    throw new Error(
      `Invalid line range ${start}–${end} (file has ${totalLines} lines).`,
    );
  }

  const slice = lines.slice(start - 1, end).join("\n");
  const rangeNote =
    start === 1 && end === totalLines
      ? `${totalLines} lines`
      : `lines ${start}–${end} of ${totalLines}`;

  const output = [
    `# ${normalizedRel} (${rangeNote})\n`,
    "```",
    slice,
    "```",
  ].join("\n");

  return finalizeOutput(output, config.redactSecrets);
}
