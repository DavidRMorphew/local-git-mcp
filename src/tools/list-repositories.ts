import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ToolContext } from "./context.js";

const MAX_DEPTH = 3;
const MAX_REPOS = 100;
const MAX_REPOS_WITH_INFO = 50;
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "target", "vendor"]);

export async function listRepositories(ctx: ToolContext): Promise<string> {
  const { config, gitService } = ctx;

  if (config.allowedRoots.length === 0) {
    return [
      "No repository roots are configured, so there is nothing to enumerate —",
      "but any absolute path to a local git repository is accepted by the other tools.",
      "",
      "To enable discovery (and restrict access to approved directories), configure roots:",
      '- env: LOCAL_GIT_MCP_ALLOWED_ROOTS="/Users/you/work:/Users/you/oss"',
      "- or CLI: local-git-mcp --root /Users/you/work --root /Users/you/oss",
    ].join("\n");
  }

  const repos: string[] = [];
  for (const root of config.allowedRoots) {
    await findRepositories(root, 0, repos);
    if (repos.length >= MAX_REPOS) break;
  }

  if (repos.length === 0) {
    return `No git repositories found under: ${config.allowedRoots.join(", ")} (searched ${MAX_DEPTH} levels deep).`;
  }

  const output: string[] = [];
  output.push(`# Git repositories under configured roots\n`);
  output.push(
    `Found ${repos.length}${repos.length >= MAX_REPOS ? "+" : ""} repositories. Pass a path below as repository_path to the other tools.\n`,
  );

  repos.sort();
  for (const [i, repoPath] of repos.entries()) {
    if (i < MAX_REPOS_WITH_INFO) {
      try {
        const info = await gitService.getRepositoryInfo(repoPath);
        output.push(
          `- ${repoPath} — branch \`${info.currentBranch}\`${info.isClean ? "" : " (uncommitted changes)"}`,
        );
      } catch {
        output.push(`- ${repoPath}`);
      }
    } else {
      output.push(`- ${repoPath}`);
    }
  }

  return output.join("\n");
}

async function findRepositories(
  dir: string,
  depth: number,
  found: string[],
): Promise<void> {
  if (found.length >= MAX_REPOS) return;

  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  // .git can be a directory (normal clone) or a file (worktree/submodule).
  if (entries.some((e) => e.name === ".git")) {
    found.push(dir);
    return; // Don't descend into a repository looking for nested ones.
  }

  if (depth >= MAX_DEPTH) return;

  for (const entry of entries) {
    if (found.length >= MAX_REPOS) return;
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
    await findRepositories(join(dir, entry.name), depth + 1, found);
  }
}
