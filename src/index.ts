#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { loadConfig, SERVER_NAME, SERVER_VERSION } from "./config.js";
import { installNetworkGuard } from "./security/network-guard.js";
import { GitService } from "./services/git-service.js";
import { FileService } from "./services/file-service.js";
import { SearchService } from "./services/search-service.js";
import type { ToolContext } from "./tools/context.js";
import { fetchDocumentation } from "./tools/documentation.js";
import { searchDocumentation } from "./tools/search.js";
import { searchCode } from "./tools/code-analysis.js";
import { fetchFile } from "./tools/fetch-file.js";
import { listRepositories } from "./tools/list-repositories.js";

const config = loadConfig();

// Install the guard before anything else runs: from here on, no code in this
// process (including dependencies) can open an outbound connection.
if (!config.allowNetwork) {
  installNetworkGuard();
}

const ctx: ToolContext = {
  config,
  gitService: new GitService(config.allowedRoots),
  fileService: new FileService(config.maxFileBytes),
  searchService: new SearchService(config.searchEngine),
};

const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

const repositoryPathSchema = z
  .string()
  .describe(
    "Absolute path to a local git repository (e.g. /Users/me/work/api-server). " +
      "Paths inside the repository also work.",
  );

/** Convert tool results/errors into MCP text results the model can read. */
function asToolResult(fn: () => Promise<string>) {
  return async () => {
    try {
      return { content: [{ type: "text" as const, text: await fn() }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text" as const, text: `Error: ${message}` }],
        isError: true,
      };
    }
  };
}

server.registerTool(
  "fetch_documentation",
  {
    title: "Fetch Repository Documentation",
    description:
      "Fetch the primary documentation of a local git repository (llms.txt, README, docs/, …). " +
      "Call this first to understand what a repository is and how it works. Fully offline.",
    inputSchema: { repository_path: repositoryPathSchema },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ repository_path }) =>
    asToolResult(() => fetchDocumentation(ctx, { repository_path }))(),
);

server.registerTool(
  "search_documentation",
  {
    title: "Search Repository Documentation & Code",
    description:
      "Search documentation and code of a local git repository by topic or concept " +
      "(e.g. \"authentication flow\", \"retry policy\"). Ranking understands code identifiers " +
      "(camelCase/snake_case), word stems, and common software synonyms; wrap the query in " +
      "quotes for exact-phrase matching. Returns ranked sections with file paths and line " +
      "ranges. If results look irrelevant, retry with different technical terms. " +
      "Use search_code instead for exact identifiers or regex patterns.",
    inputSchema: {
      repository_path: repositoryPathSchema,
      query: z.string().describe("Topic or concept to search for; quote a phrase for exact-phrase matching"),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ repository_path, query }) =>
    asToolResult(() => searchDocumentation(ctx, { repository_path, query }))(),
);

server.registerTool(
  "search_code",
  {
    title: "Search Code (regex)",
    description:
      "Search file contents of a local git repository line-by-line with a case-insensitive " +
      "regular expression (falls back to literal text if the regex is invalid). " +
      "Returns matches with line numbers and surrounding context. " +
      "Only files visible to git are searched — gitignored files are excluded.",
    inputSchema: {
      repository_path: repositoryPathSchema,
      query: z.string().describe("Regular expression or literal text to find (case-insensitive)"),
      file_pattern: z
        .string()
        .optional()
        .describe('Optional glob to narrow the search, e.g. "*.ts" or "src/**/*.py"'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ repository_path, query, file_pattern }) =>
    asToolResult(() => searchCode(ctx, { repository_path, query, file_pattern }))(),
);

server.registerTool(
  "fetch_file",
  {
    title: "Fetch File Contents",
    description:
      "Read a specific file from a local git repository by its repo-relative path, optionally " +
      "limited to a line range. Use this to read full context after a search result points at a file. " +
      "Gitignored files and paths outside the repository are refused.",
    inputSchema: {
      repository_path: repositoryPathSchema,
      file_path: z
        .string()
        .describe('Path of the file relative to the repository root, e.g. "src/index.ts"'),
      start_line: z.number().int().min(1).optional().describe("First line to include (1-based)"),
      end_line: z.number().int().min(1).optional().describe("Last line to include (inclusive)"),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ repository_path, file_path, start_line, end_line }) =>
    asToolResult(() =>
      fetchFile(ctx, { repository_path, file_path, start_line, end_line }),
    )(),
);

server.registerTool(
  "list_repositories",
  {
    title: "List Available Repositories",
    description:
      "List local git repositories under the roots this server is configured to access. " +
      "Use this to discover valid repository_path values for the other tools.",
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => asToolResult(() => listRepositories(ctx))(),
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stderr only — stdout belongs to the MCP protocol.
  console.error(
    `[${SERVER_NAME}] v${SERVER_VERSION} ready on stdio | ` +
      `network: ${config.allowNetwork ? "ALLOWED" : "blocked"} | ` +
      `redaction: ${config.redactSecrets ? "on" : "OFF"} | ` +
      `search: ${config.searchEngine} | ` +
      `roots: ${config.allowedRoots.length > 0 ? config.allowedRoots.join(", ") : "(unrestricted)"}`,
  );
}

main().catch((error) => {
  console.error(`[${SERVER_NAME}] fatal:`, error);
  process.exit(1);
});
