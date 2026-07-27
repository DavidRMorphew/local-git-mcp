import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { expandHome } from "../config.js";

const execFileAsync = promisify(execFile);

export interface RepoInfo {
  repositoryPath: string;
  currentBranch: string;
  headCommit: string | null;
  remoteUrl?: string;
  isClean: boolean;
}

export interface IndexState {
  /** Changes whenever HEAD moves or the set of modified files changes. */
  key: string;
  /** True when the working tree has uncommitted changes. */
  dirty: boolean;
}

function isExecError(error: unknown): error is Error & { code?: number } {
  return error instanceof Error;
}

/**
 * All git access for the server. Only local, read-only subcommands are ever
 * invoked (rev-parse, status, ls-files, check-ignore, config --get); nothing
 * here can contact a remote.
 */
export class GitService {
  constructor(private readonly allowedRoots: string[] = []) {}

  private async git(repoPath: string, args: string[]): Promise<string> {
    const { stdout } = await execFileAsync("git", ["-C", repoPath, ...args], {
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
    });
    return stdout;
  }

  /**
   * Normalize and validate a user-supplied repository path:
   * expand ~, make absolute, resolve symlinks, enforce the configured
   * allowlist, and confirm it is inside a git work tree.
   * Returns the canonical (realpath) directory to use for all further calls.
   */
  async resolveRepository(repositoryPath: string): Promise<string> {
    if (!repositoryPath || !repositoryPath.trim()) {
      throw new Error("repository_path must not be empty.");
    }
    const abs = resolve(expandHome(repositoryPath.trim()));

    let real: string;
    try {
      real = await realpath(abs);
    } catch {
      throw new Error(`Repository path does not exist: ${repositoryPath}`);
    }

    if (this.allowedRoots.length > 0) {
      const roots = await Promise.all(
        this.allowedRoots.map(async (root) => {
          try {
            return await realpath(root);
          } catch {
            return root;
          }
        }),
      );
      const inside = roots.some(
        (root) => real === root || real.startsWith(root + sep),
      );
      if (!inside) {
        throw new Error(
          `Repository path is outside the roots this server is allowed to access: ${repositoryPath}. ` +
            "Allowed roots are configured via LOCAL_GIT_MCP_ALLOWED_ROOTS or --root.",
        );
      }
    }

    try {
      const out = await this.git(real, ["rev-parse", "--is-inside-work-tree"]);
      if (out.trim() !== "true") throw new Error("not a work tree");
    } catch {
      throw new Error(
        `Not a git repository (or not inside a work tree): ${repositoryPath}`,
      );
    }

    return real;
  }

  /**
   * Every file git considers part of the project: tracked files plus
   * untracked-but-not-ignored ones. Gitignored files (.env, credentials,
   * build output) are deliberately invisible to this server.
   */
  async listFiles(repoPath: string): Promise<string[]> {
    const out = await this.git(repoPath, [
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "-z",
    ]);
    return out.split("\0").filter(Boolean);
  }

  /** True when git ignores the given repo-relative path. */
  async isIgnored(repoPath: string, relativePath: string): Promise<boolean> {
    try {
      await this.git(repoPath, ["check-ignore", "-q", "--", relativePath]);
      return true; // exit 0 = ignored
    } catch (error) {
      if (isExecError(error) && error.code === 1) return false;
      throw new Error(`Failed to check ignore status for ${relativePath}`);
    }
  }

  async getRepositoryInfo(repoPath: string): Promise<RepoInfo> {
    let currentBranch = "(no commits yet)";
    let headCommit: string | null = null;
    try {
      currentBranch = (
        await this.git(repoPath, ["rev-parse", "--abbrev-ref", "HEAD"])
      ).trim();
      headCommit = (await this.git(repoPath, ["rev-parse", "HEAD"])).trim();
    } catch {
      // Freshly initialized repository without commits.
    }

    let remoteUrl: string | undefined;
    try {
      remoteUrl = (
        await this.git(repoPath, ["config", "--get", "remote.origin.url"])
      ).trim();
    } catch {
      // No origin remote configured.
    }

    const status = await this.git(repoPath, ["status", "--porcelain"]);

    return {
      repositoryPath: repoPath,
      currentBranch,
      headCommit,
      remoteUrl: remoteUrl || undefined,
      isClean: status.trim() === "",
    };
  }

  /**
   * Cheap change-detection fingerprint used to decide whether a cached
   * search index is still valid.
   */
  async getIndexState(repoPath: string): Promise<IndexState> {
    let head = "NO_HEAD";
    try {
      head = (await this.git(repoPath, ["rev-parse", "HEAD"])).trim();
    } catch {
      // Repository without commits.
    }
    const status = await this.git(repoPath, ["status", "--porcelain", "-z"]);
    const statusHash = createHash("sha1")
      .update(status)
      .digest("hex")
      .slice(0, 16);
    return {
      key: `${head}:${statusHash}`,
      dirty: status.trim() !== "",
    };
  }
}
