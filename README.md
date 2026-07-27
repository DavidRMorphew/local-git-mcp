# 🔍 Local Git MCP Server

[![Node.js](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/typescript-5.6+-blue)](https://www.typescriptlang.org/)
[![Apache 2.0 License](https://img.shields.io/badge/license-Apache%202.0-green)](LICENSE)

> **Give your AI coding assistant offline access to your local Git repositories — with zero leakage by construction.**

A privacy-first [MCP](https://modelcontextprotocol.io) server for work machines: search, read, and analyze locally cloned repositories from any MCP-compatible client (GitHub Copilot Chat, Claude Code, Claude Desktop, Cursor, …) without a single byte leaving your computer.

## 🔒 The No-Leakage Guarantees

This project exists because remote documentation servers (including the excellent [git-mcp](https://github.com/idosal/git-mcp) it was inspired by) route your queries through third-party infrastructure and collect telemetry. This server is the opposite, and enforces it **by construction, not by promise**:

| Guarantee | How it's enforced |
| --- | --- |
| **No outbound network** | At startup the process disables `fetch`, `http(s)`, `net`, `tls`, and `dgram` — any attempt by any dependency to phone home throws. |
| **No telemetry** | There is no analytics, crash-reporting, or usage-tracking code, and the network guard would break it anyway. |
| **Gitignored files stay invisible** | File discovery uses `git ls-files` — `.env`, credentials, key files, and build output that you gitignored can never enter search results or AI context. |
| **Secrets are redacted** | All tool output passes through a redaction layer (GitHub/GitLab/AWS/Slack/Stripe/npm tokens, private key blocks, JWTs, URL credentials, `password = "…"` assignments) before it reaches the assistant. |
| **Scoped file access** | Optional allowlist restricts the server to approved directories; path traversal, symlink escapes, and `.git/` internals are always refused. |
| **Auditable supply chain** | Only 4 runtime dependencies (`@modelcontextprotocol/sdk`, `zod`, `fuse.js`, `picomatch`), no install scripts, ~2,300 lines of TypeScript. Even search ranking (BM25), stemming, and synonyms are implemented in-repo instead of imported. |

Why redaction matters even locally: your MCP client forwards tool results to a **cloud LLM**. Anything this server returns can end up in a third-party context window — so it scrubs secrets before they get there.

See [SECURITY.md](SECURITY.md) for the full threat model and how to verify these claims yourself.

## 🚀 Quick Start

### Prerequisites

- Node.js 20+
- `git` on your PATH
- Repositories you want to search, cloned locally

### 1. Install & build

```bash
git clone https://github.com/DavidRMorphew/local-git-mcp.git
cd local-git-mcp
npm ci
npm run build
```

### 2. Configure your MCP client

<details open>
<summary><strong>VS Code / GitHub Copilot</strong></summary>

Prerequisite: a current VS Code with the GitHub Copilot extension (MCP is configured through it).

**For all your projects (recommended for daily use):** open the Command Palette (`Cmd/Ctrl+Shift+P`) → **MCP: Open User Configuration** and add the server to your user-level `mcp.json`.

**For a single project instead:** put the same block in `.vscode/mcp.json` at the workspace root.

Either way, the config is:

```json
{
  "servers": {
    "local-git-mcp": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/local-git-mcp/dist/index.js"],
      "env": {
        "LOCAL_GIT_MCP_ALLOWED_ROOTS": "/Users/you/work"
      }
    }
  }
}
```

**Start it:** when `mcp.json` is open in the editor, VS Code shows the server's status inline with **Start**/**Restart** actions — click **Start** (VS Code asks you to trust the server on first start). You can check on it any time with Command Palette → **MCP: List Servers** (which also gets you to its output log).

</details>

<details>
<summary><strong>Claude Code</strong></summary>

```bash
claude mcp add local-git -e LOCAL_GIT_MCP_ALLOWED_ROOTS=/Users/you/work -- node /absolute/path/to/local-git-mcp/dist/index.js
```

</details>

<details>
<summary><strong>Claude Desktop</strong></summary>

`claude_desktop_config.json` uses the same `command`/`args`/`env` shape as the VS Code example (under a top-level `mcpServers` key instead of `servers`).

</details>

`LOCAL_GIT_MCP_ALLOWED_ROOTS` is optional but recommended on work machines: it restricts the server to approved directories *and* enables the `list_repositories` tool so the assistant can discover repos without you typing full paths.

### 3. Use it

In VS Code, MCP tools run in **agent mode**: open the Chat view, pick **Agent** from the mode dropdown, then click the **tools icon** in the chat box and confirm the `local-git-mcp` tools are checked. (In Claude Code / Claude Desktop the tools are available as soon as the server is added.)

Then just ask — the agent picks the right tool, and you approve the first tool call when prompted:

```
💬 "List my available repositories"
💬 "Fetch the documentation for /Users/you/work/api-server"
💬 "Search for 'retry policy' in the api-server repo"
💬 "Find usages of handleLogin in /Users/you/work/api-server (search_code)"
```

If nothing happens: verify the server is running (**MCP: List Servers** → **Show Output**) and that its tools are enabled in the chat tools picker.

## 🛠 Available Tools

| Tool | Purpose |
| --- | --- |
| `list_repositories` | Discover git repositories under the configured roots (paths, branch, dirty state) |
| `fetch_documentation` | Primary docs of a repo — `llms.txt`, README, `docs/`, prioritized and budgeted |
| `search_documentation` | BM25 search over docs *and* code with identifier-aware tokenization, stemming, and curated synonyms; results carry file + line ranges |
| `search_code` | Case-insensitive regex search (literal fallback) with line numbers and context, like a safe `grep` |
| `fetch_file` | Read one file (optionally a line range) — the natural follow-up to any search result |

All tools are read-only and annotated as such (`readOnlyHint`, `openWorldHint: false`).

There is deliberately **no** `fetch_generic_url_content` tool (the original's URL fetcher): it requires network access, which this server refuses on principle.

## ⚙️ Configuration

Everything is configured via environment variables (or flags) in your MCP client config — no config files, no state:

| Variable | Default | Meaning |
| --- | --- | --- |
| `LOCAL_GIT_MCP_ALLOWED_ROOTS` | *(unset — any local repo)* | Colon-separated directories the server may access; also enables `list_repositories`. CLI equivalent: `--root <dir>` (repeatable) |
| `LOCAL_GIT_MCP_REDACT` | `1` (on) | Set `0` to disable secret redaction of tool output |
| `LOCAL_GIT_MCP_ALLOW_NETWORK` | `0` (blocked) | Set `1` to skip installing the network kill switch (not recommended) |
| `LOCAL_GIT_MCP_MAX_FILE_BYTES` | `1048576` | Files larger than this are skipped (never partially read) |
| `LOCAL_GIT_MCP_MAX_INDEX_FILES` | `5000` | Cap on files per repository search index |
| `LOCAL_GIT_MCP_SEARCH_ENGINE` | `bm25` | Ranking engine for `search_documentation`; `fuse` selects the legacy fuzzy matcher |

## 🏗 How It Works

```
┌─────────────────┐    stdio     ┌───────────────────────────┐    execFile    ┌──────────────┐
│   MCP Client    │─────────────▶│   local-git-mcp           │───────────────▶│  git (local  │
│ (Copilot/Claude)│◀─────────────│   • network kill switch   │◀───────────────│  subcommands │
└─────────────────┘              │   • git-visible files only│                │  only)       │
                                 │   • secret redaction      │                └──────────────┘
                                 └───────────────────────────┘
```

- **File discovery** is `git ls-files --cached --others --exclude-standard`: tracked plus untracked-but-not-ignored files. What git can't see, the assistant can't see.
- **Search index**: documentation is chunked by markdown heading, code by 60-line overlapping windows. Chunks are ranked with **BM25** (the same family of ranking used by real search engines) with title/path field boosts. Queries and documents go through **identifier-aware tokenization** (`handleLogin` → `handle` + `login`), **Porter stemming** ("caching" matches "cache"), and a **curated synonym table** ("throttle" finds "rate limiting") — all implemented in-repo, deterministic, and auditable. No embedding models, no tokens, no GPU: the calling LLM supplies deeper semantics by reformulating queries, which the tool description encourages. Synonym-expanded terms are down-weighted so exact matches always win.
- **Index freshness**: the index is fingerprinted with `HEAD` + `git status`; it rebuilds automatically on commits or file-set changes, with a short TTL for dirty working trees.
- **Safety rails everywhere**: binary sniffing, per-file size caps, regex-scan time budget, output size budgets, symlink containment checks.
- **Repository subdirectories** work too: pass `/repo/docs` as `repository_path` to scope every tool to that subtree.

## 🔧 Development

```bash
npm run dev        # run from source with watch
npm run typecheck  # tsc --noEmit
npm test           # vitest (93 tests, incl. integration against a real temp git repo)
npm run build      # emit dist/
npm run eval       # retrieval-quality eval (bm25 vs fuse) against this repo
```

### Search quality eval

`eval/` contains a retrieval eval harness: query → expected-file cases, scored with Hit@k and MRR against both engines. Against this repository's 22 dogfood cases (several phrased with vocabulary that doesn't literally appear in the target file):

| metric | bm25 | fuse |
| --- | --- | --- |
| Hit@1 | 64% | 41% |
| Hit@3 | 77% | 64% |
| Hit@10 | 100% | 86% |
| MRR@10 | 0.74 | 0.55 |
| 22 queries | ~1 ms | ~1 s |

To evaluate against one of your own repositories, write a case file (see `eval/cases/local-git-mcp.json` for the format) and run:

```bash
npm run eval -- --repo /path/to/your/repo --cases your-cases.json
```

### Project structure

```
src/
├── config.ts                  # env/CLI configuration
├── security/
│   ├── network-guard.ts       # process-wide outbound network kill switch
│   └── redact.ts              # secret redaction of all tool output
├── services/
│   ├── git-service.ts         # git subprocess wrapper (local read-only commands)
│   ├── file-service.ts        # classification, safe reads, doc prioritization
│   ├── chunker.ts             # markdown/code chunking
│   ├── indexing.ts            # repo → chunks (shared by search tool and eval)
│   ├── search-types.ts        # shared search interfaces (chunks, engines)
│   ├── tokenize.ts            # identifier splitting, stopwords, query weighting
│   ├── stemmer.ts             # Porter stemmer (implemented in-repo)
│   ├── synonyms.ts            # curated software-domain synonym groups
│   ├── bm25-engine.ts         # default BM25 ranking engine
│   ├── fuse-engine.ts         # legacy fuzzy engine (fallback + eval baseline)
│   └── search-service.ts      # per-repo index cache with invalidation
├── tools/                     # one module per MCP tool
└── index.ts                   # McpServer wiring (stdio)
eval/                          # retrieval-quality harness + case files
```

## 📝 License & Attribution

Apache 2.0 — see [LICENSE](LICENSE).

This project builds upon concepts from the original [git-mcp](https://github.com/idosal/git-mcp) project (Apache 2.0). See [NOTICE](NOTICE).
