import { delimiter, join, resolve } from "node:path";
import { homedir } from "node:os";
import type { SearchEngineKind } from "./services/search-types.js";

export const SERVER_NAME = "local-git-mcp";
export const SERVER_VERSION = "2.1.0";

export interface ServerConfig {
  /**
   * Directories the server is allowed to operate in. Every repository_path
   * argument must resolve to a location inside one of these roots.
   * Empty array = no restriction (any local git repository is accepted).
   */
  allowedRoots: string[];
  /** Scrub known secret formats from all tool output. Default: true. */
  redactSecrets: boolean;
  /** Leave Node's network APIs intact. Default: false (network disabled). */
  allowNetwork: boolean;
  /** Files larger than this are skipped when reading/indexing. */
  maxFileBytes: number;
  /** Hard cap on the number of files added to a repository search index. */
  maxIndexFiles: number;
  /** Ranking engine for search_documentation. Default: bm25. */
  searchEngine: SearchEngineKind;
}

export function expandHome(p: string): string {
  if (p === "~") return homedir();
  if (p.startsWith("~/")) return join(homedir(), p.slice(2));
  return p;
}

function parseBool(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value === "") return defaultValue;
  return !["0", "false", "off", "no"].includes(value.trim().toLowerCase());
}

function parsePositiveInt(
  value: string | undefined,
  defaultValue: number,
): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultValue;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  argv: string[] = process.argv.slice(2),
): ServerConfig {
  const roots: string[] = [];

  const envRoots = env.LOCAL_GIT_MCP_ALLOWED_ROOTS;
  if (envRoots) {
    roots.push(...envRoots.split(delimiter).filter(Boolean));
  }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root" && argv[i + 1]) {
      roots.push(argv[++i]);
    }
  }

  return {
    allowedRoots: roots.map((r) => resolve(expandHome(r.trim()))),
    redactSecrets: parseBool(env.LOCAL_GIT_MCP_REDACT, true),
    allowNetwork: parseBool(env.LOCAL_GIT_MCP_ALLOW_NETWORK, false),
    maxFileBytes: parsePositiveInt(
      env.LOCAL_GIT_MCP_MAX_FILE_BYTES,
      1024 * 1024,
    ),
    maxIndexFiles: parsePositiveInt(env.LOCAL_GIT_MCP_MAX_INDEX_FILES, 5000),
    searchEngine:
      env.LOCAL_GIT_MCP_SEARCH_ENGINE?.trim().toLowerCase() === "fuse"
        ? "fuse"
        : "bm25",
  };
}
