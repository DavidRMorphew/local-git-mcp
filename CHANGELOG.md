# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.1.0] - 2026-07-27

Search-quality release: BM25 replaces fuzzy matching as the default engine, closing most of the "semantic search" gap with zero new dependencies, zero tokens, and no embedding models — the work-machine-friendly answer.

### Added

- **BM25 ranking engine** (default) with title/path field boosts, implemented in-repo (~150 lines, no dependency).
- **Identifier-aware tokenization**: `handleLogin` is findable via "handle login" and vice versa; snake_case, SCREAMING_CASE, acronym, and letter↔digit boundaries all split. Compound identifiers are also indexed whole, so exact matches stay precise.
- **Porter stemmer** (in-repo): "caching"/"cached"/"caches" all match "cache"; validated against 25 canonical test vectors.
- **Curated synonym table** (~40 software-domain groups, in-repo and auditable): "throttle" finds "rate limiting", "scrub" finds "redact". Synonym-expanded terms are weighted at 0.4 so exact matches always outrank them.
- **Retrieval eval harness** (`npm run eval`): query → expected-file cases scored with Hit@1/3/10 and MRR@10 against both engines; bundled dogfood case file, `--repo`/`--cases` flags for evaluating your own repositories.
- `LOCAL_GIT_MCP_SEARCH_ENGINE=fuse` selects the legacy fuzzy engine.

### Changed

- `search_documentation` now uses BM25 by default. On the bundled 22-case eval: Hit@1 64% vs 41%, Hit@10 100% vs 86%, MRR@10 0.74 vs 0.55, and ~1000× faster queries than the fuzzy engine.
- Quoted queries are now enforced as exact phrases by the BM25 engine (previously best-effort fuzzy).
- The tool description now tells the calling assistant to reformulate and retry when results look irrelevant — in MCP, the client LLM is the real semantic layer.
- Test suite grown from 46 to 93 tests.

## [2.0.0] - 2026-07-27

Security-hardening release: the "no leakage" goal is now enforced by construction. See SECURITY.md for the threat model.

### Added

- **Network kill switch**: `fetch`, `http(s)`, `net`, `tls`, and `dgram` are disabled process-wide at startup (opt out with `LOCAL_GIT_MCP_ALLOW_NETWORK=1`).
- **Secret redaction** of all tool output (GitHub/GitLab/AWS/Google/Slack/Stripe/npm/SendGrid tokens, private key blocks, JWTs, URL credentials, quoted credential assignments), on by default (`LOCAL_GIT_MCP_REDACT=0` to disable), with a transparency note when something was redacted.
- **Repository allowlist** via `LOCAL_GIT_MCP_ALLOWED_ROOTS` (colon-separated) or repeatable `--root` flags; paths are containment-checked after symlink resolution.
- New tool **`fetch_file`**: read a specific file (optionally a line range) with path-traversal, symlink-escape, `.git/`, and gitignore refusal.
- New tool **`list_repositories`**: discover repositories under the configured roots (path, branch, dirty state).
- Index invalidation: search indexes are fingerprinted with `HEAD` + `git status` and rebuild automatically on changes (plus a 60 s TTL for dirty working trees). Previously indexes lived until restart.
- Safety rails: binary-file sniffing, per-file size cap, regex pattern/line length caps, 10 s scan deadline, index and output size budgets.
- Test suite: 46 vitest tests including integration tests against a real temporary git repository (traversal, symlink, gitignore, redaction, allowlist cases).
- `bin` entry, `engines` (Node 20+), `npm run typecheck`.

### Changed

- **BREAKING (behavior)**: file discovery now uses `git ls-files --cached --others --exclude-standard` instead of directory globbing. Gitignored files (e.g. `.env`, build output) are no longer indexed, searched, or readable — this is the core leakage fix.
- `search_documentation` now indexes chunked content (markdown sections, 60-line code windows) instead of whole files; results include line ranges and are deduplicated per file.
- `search_code` scans **all** git-visible text files (the silent 50-file cap is gone), falls back to literal search for invalid regexes, supports basename globs (`*.ts` now matches nested files), and reports accurate context line numbers.
- `fetch_documentation` prioritizes `llms.txt` → root README → `docs/` deterministically, budgets output size, and lists remaining doc paths so the assistant can follow up with `fetch_file`.
- Migrated to the high-level `McpServer` API with zod schemas and tool annotations (`readOnlyHint`, `openWorldHint: false`); errors now return as readable tool results instead of protocol errors.
- Runtime dependencies reduced from 8 to 4 (`@modelcontextprotocol/sdk`, `zod`, `fuse.js`, `picomatch`); `simple-git` replaced by direct `git` subprocess calls (local read-only subcommands only, `GIT_TERMINAL_PROMPT=0`).

### Removed

- Unused/dead dependencies and code: `chokidar` (never used), `marked` (HTML output was never consumed), `mime-types`, `gray-matter` (replaced by minimal front-matter handling), `fast-glob`, `simple-git`.

### Fixed

- `search_code` silently skipped matches due to a stateful `g`-flag regex reused across `.test()` calls.
- Context line numbers in `search_code` were wrong for matches near the start of a file.
- `*.kotlin` extension typo (Kotlin files are `.kt`/`.kts`) — moot now that discovery is git-based.
- Invalid regex input crashed `search_code`; symlinks could pull out-of-repo content into results; unbounded file reads could exhaust memory on huge files.

## [1.0.0] - 2025-01-10

### Added

- Initial release of Local Git MCP Server
- Offline documentation and code search capabilities
- Three core tools: `fetch_documentation`, `search_documentation`, `search_code`
- Fuzzy search powered by Fuse.js with intelligent query processing
- Regex-based code search with contextual snippets
- In-memory indexing for fast performance
- Support for multiple documentation patterns (README\*, docs/\*\*, etc.)
- MCP-compatible interface for AI assistants like GitHub Copilot Chat
- Comprehensive TypeScript implementation
- Apache 2.0 license with proper attribution

### Features

- **Smart Documentation Discovery**: Automatically finds and indexes README files, docs folders, and other documentation
- **Intelligent Search**: Fuzzy search with weighted scoring (content 70%, title 20%, file path 10%)
- **Code Pattern Matching**: Regex-based search across code files with context
- **Offline Operation**: No network access required - fully local operation
- **Memory Efficient**: In-memory caching per repository with automatic cleanup
- **Extensible Architecture**: Clean separation of services and tools

### Technical Details

- Built with TypeScript 5.3+
- Requires Node.js 18+
- Uses stdio for MCP communication
- Supports ESM modules
- Comprehensive error handling and logging
