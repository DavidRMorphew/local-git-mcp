import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { GitService } from "../src/services/git-service.js";
import { FileService } from "../src/services/file-service.js";
import { SearchService } from "../src/services/search-service.js";
import type { ToolContext } from "../src/tools/context.js";
import { fetchDocumentation } from "../src/tools/documentation.js";
import { searchDocumentation } from "../src/tools/search.js";
import { searchCode } from "../src/tools/code-analysis.js";
import { fetchFile } from "../src/tools/fetch-file.js";

const exec = promisify(execFile);

const FAKE_GITHUB_TOKEN = "ghp_" + "f".repeat(36);
const FAKE_AWS_KEY = "AKIA" + "Z".repeat(16);

let workDir: string;
let repoDir: string;
let ctx: ToolContext;

async function git(...args: string[]) {
  await exec("git", ["-C", repoDir, ...args]);
}

function makeContext(overrides: Partial<ToolContext["config"]> = {}): ToolContext {
  const config = {
    allowedRoots: [] as string[],
    redactSecrets: true,
    allowNetwork: false,
    maxFileBytes: 1024 * 1024,
    maxIndexFiles: 5000,
    searchEngine: "bm25" as const,
    ...overrides,
  };
  return {
    config,
    gitService: new GitService(config.allowedRoots),
    fileService: new FileService(config.maxFileBytes),
    searchService: new SearchService(config.searchEngine),
  };
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "local-git-mcp-test-"));
  repoDir = join(workDir, "demo-repo");
  await mkdir(repoDir);

  await exec("git", ["-C", repoDir, "init", "-b", "main"]);
  await git("config", "user.email", "test@example.com");
  await git("config", "user.name", "Test User");
  await git("config", "commit.gpgsign", "false");

  await writeFile(
    join(repoDir, "README.md"),
    [
      "# Demo Project",
      "",
      "A sample service demonstrating authentication and session handling.",
      "",
      "## Getting Started",
      "",
      "Run `npm install` and configure your database connection.",
    ].join("\n"),
  );

  await mkdir(join(repoDir, "docs"));
  await writeFile(
    join(repoDir, "docs", "auth-guide.md"),
    [
      "---",
      "title: Authentication Guide",
      "---",
      "",
      "# Authentication Guide",
      "",
      "We use JSON Web Tokens for stateless authentication.",
      "Refresh tokens rotate on every login attempt.",
    ].join("\n"),
  );

  await mkdir(join(repoDir, "src"));
  await writeFile(
    join(repoDir, "src", "auth.ts"),
    [
      "// Authentication helpers",
      `const CI_TOKEN = "${FAKE_GITHUB_TOKEN}";`,
      "",
      "export function handleLogin(user: string, password: string): boolean {",
      "  return user.length > 0 && password.length >= 12;",
      "}",
    ].join("\n"),
  );

  await writeFile(join(repoDir, ".gitignore"), ".env\n");
  await writeFile(
    join(repoDir, ".env"),
    `AWS_ACCESS_KEY_ID=${FAKE_AWS_KEY}\nDB_PASSWORD=supersecretpassword\n`,
  );

  // A symlink pointing outside the repository (untracked but git-visible).
  await writeFile(join(workDir, "outside-secret.txt"), "outside contents");
  await symlink(join(workDir, "outside-secret.txt"), join(repoDir, "link.txt"));

  await git("add", "-A");
  await git("commit", "-m", "initial commit");

  ctx = makeContext();
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe("fetch_documentation", () => {
  it("returns README and docs content, never gitignored files", async () => {
    const out = await fetchDocumentation(ctx, { repository_path: repoDir });
    expect(out).toContain("Demo Project");
    expect(out).toContain("docs/auth-guide.md");
    expect(out).toContain("Authentication Guide");
    expect(out).not.toContain(FAKE_AWS_KEY);
    expect(out).not.toContain("supersecretpassword");
  });

  it("accepts a subdirectory of the repository and scopes to it", async () => {
    const out = await fetchDocumentation(ctx, {
      repository_path: join(repoDir, "docs"),
    });
    expect(out).toContain("Authentication Guide");
    expect(out).not.toContain("Demo Project");
  });

  it("rejects a non-repository path", async () => {
    await expect(
      fetchDocumentation(ctx, { repository_path: workDir }),
    ).rejects.toThrow(/Not a git repository/);
  });

  it("rejects a nonexistent path", async () => {
    await expect(
      fetchDocumentation(ctx, { repository_path: "/definitely/not/here" }),
    ).rejects.toThrow(/does not exist/);
  });
});

describe("search_documentation", () => {
  it("finds documentation by topic with file and line info", async () => {
    const out = await searchDocumentation(ctx, {
      repository_path: repoDir,
      query: "authentication tokens",
    });
    expect(out).toMatch(/auth-guide\.md|README\.md/);
    expect(out).toMatch(/lines \d+–\d+/);
    expect(out).not.toContain(FAKE_AWS_KEY);
    expect(out).not.toContain("supersecretpassword");
  });

  it("redacts secrets that appear in indexed code", async () => {
    const out = await searchDocumentation(ctx, {
      repository_path: repoDir,
      query: "CI_TOKEN",
    });
    expect(out).not.toContain(FAKE_GITHUB_TOKEN);
  });

  it("finds camelCase identifiers from space-separated words", async () => {
    const out = await searchDocumentation(ctx, {
      repository_path: repoDir,
      query: "handle login",
    });
    expect(out).toContain("src/auth.ts");
  });

  it("supports the legacy fuse engine via config", async () => {
    const fuseCtx = makeContext({ searchEngine: "fuse" });
    const out = await searchDocumentation(fuseCtx, {
      repository_path: repoDir,
      query: "authentication",
    });
    expect(out).toMatch(/auth-guide\.md|README\.md/);
  });
});

describe("search_code", () => {
  it("finds identifiers with correct line numbers", async () => {
    const out = await searchCode(ctx, {
      repository_path: repoDir,
      query: "handleLogin",
    });
    expect(out).toContain("src/auth.ts");
    // handleLogin is declared on line 4 of src/auth.ts.
    expect(out).toMatch(/> 4: export function handleLogin/);
  });

  it("matches on every line, not alternating ones (no stale lastIndex)", async () => {
    const out = await searchCode(ctx, {
      repository_path: repoDir,
      query: "auth",
      file_pattern: "*.md",
    });
    // Both consecutive doc lines mentioning auth* must be reported.
    expect(out).toContain("stateless authentication");
    expect(out).toContain("Refresh tokens rotate");
  });

  it("supports basename glob patterns like *.ts anywhere in the tree", async () => {
    const out = await searchCode(ctx, {
      repository_path: repoDir,
      query: "handleLogin",
      file_pattern: "*.ts",
    });
    expect(out).toContain("src/auth.ts");
  });

  it("falls back to literal search for invalid regexes", async () => {
    const out = await searchCode(ctx, {
      repository_path: repoDir,
      query: "handleLogin(user",
    });
    expect(out).toContain("searched as literal text");
    expect(out).toContain("src/auth.ts");
  });

  it("never scans gitignored files and redacts tokens in tracked ones", async () => {
    const out = await searchCode(ctx, {
      repository_path: repoDir,
      query: "AWS_ACCESS_KEY_ID|CI_TOKEN",
    });
    expect(out).not.toContain(FAKE_AWS_KEY);
    expect(out).not.toContain(FAKE_GITHUB_TOKEN);
    expect(out).not.toContain(".env");
    expect(out).toContain("[REDACTED:github-token]");
  });
});

describe("fetch_file", () => {
  it("reads a file with a line range", async () => {
    const out = await fetchFile(ctx, {
      repository_path: repoDir,
      file_path: "src/auth.ts",
      start_line: 4,
      end_line: 6,
    });
    expect(out).toContain("lines 4–6 of 6");
    expect(out).toContain("handleLogin");
    expect(out).not.toContain("CI_TOKEN"); // outside the range
  });

  it("redacts secrets in file contents", async () => {
    const out = await fetchFile(ctx, {
      repository_path: repoDir,
      file_path: "src/auth.ts",
    });
    expect(out).toContain("[REDACTED:github-token]");
    expect(out).not.toContain(FAKE_GITHUB_TOKEN);
  });

  it("refuses path traversal", async () => {
    await expect(
      fetchFile(ctx, {
        repository_path: repoDir,
        file_path: "../outside-secret.txt",
      }),
    ).rejects.toThrow(/escapes the repository/);
  });

  it("refuses absolute paths", async () => {
    await expect(
      fetchFile(ctx, { repository_path: repoDir, file_path: "/etc/hosts" }),
    ).rejects.toThrow(/must be relative/);
  });

  it("refuses symlinks that resolve outside the repository", async () => {
    await expect(
      fetchFile(ctx, { repository_path: repoDir, file_path: "link.txt" }),
    ).rejects.toThrow(/resolves outside the repository/);
  });

  it("refuses gitignored files", async () => {
    await expect(
      fetchFile(ctx, { repository_path: repoDir, file_path: ".env" }),
    ).rejects.toThrow(/gitignored/);
  });

  it("refuses .git internals", async () => {
    await expect(
      fetchFile(ctx, { repository_path: repoDir, file_path: ".git/config" }),
    ).rejects.toThrow(/\.git directory/);
  });
});

describe("allowed roots", () => {
  it("rejects repositories outside the configured roots", async () => {
    const restricted = makeContext({ allowedRoots: ["/no/such/root"] });
    await expect(
      fetchDocumentation(restricted, { repository_path: repoDir }),
    ).rejects.toThrow(/outside the roots/);
  });

  it("accepts repositories inside a configured root", async () => {
    const permitted = makeContext({ allowedRoots: [workDir] });
    const out = await fetchDocumentation(permitted, {
      repository_path: repoDir,
    });
    expect(out).toContain("Demo Project");
  });
});
