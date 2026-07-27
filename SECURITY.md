# Security & Threat Model

This document explains what local-git-mcp protects against, how, and how to verify it yourself. The design goal: **a tool you can run on a corporate machine and defend in a security review.**

## Threat model

The assets being protected are (1) the contents of your local repositories — especially secrets — and (2) metadata about what you work on.

| Threat | Mitigation |
| --- | --- |
| Server or a dependency exfiltrates data over the network | Process-wide network kill switch installed at startup: `globalThis.fetch`, `http.request/get`, `https.request/get`, `net.connect/createConnection`, `net.Socket.prototype.connect`, `tls.connect`, and `dgram.createSocket` are replaced with functions that throw. No code path in this process can open an outbound connection. |
| Secrets in local files reach a cloud LLM via tool output | Two layers: gitignored files (where secrets usually live: `.env`, key files, credential stores) are **never discovered** because file listing uses `git ls-files`; and all tool output is passed through a secret-redaction layer covering issuer-prefixed tokens (GitHub, GitLab, AWS, Google, Slack, Stripe, npm, SendGrid, `sk-*`), private key blocks, JWTs, URL-embedded credentials, and quoted credential assignments. |
| The AI client requests files outside approved areas | Optional root allowlist (`LOCAL_GIT_MCP_ALLOWED_ROOTS` / `--root`): every `repository_path` must resolve (after symlink resolution) inside an approved root. |
| Path traversal / symlink escape via `fetch_file` | `file_path` must be relative; the lexical path must stay inside the repository; the *realpath* after symlink resolution must also stay inside; `.git/` internals (which can contain credentialed remote URLs) are refused; gitignored files are refused. |
| Telemetry / analytics | None exists in the codebase, and the network guard would break any that a dependency tried to add. |
| Supply-chain risk | 4 runtime dependencies, all without install scripts: `@modelcontextprotocol/sdk` (protocol), `zod` (schemas, required by the SDK), `fuse.js` (legacy search fallback, zero deps), `picomatch` (globs, zero deps). Install with `npm ci` to get the locked tree. |
| Resource abuse / accidental DoS | Per-file size cap (1 MiB default), binary sniffing, regex pattern length cap, per-line length cap, 10 s scan deadline, index file-count cap, output size budgets. |

## What this server does NOT protect against

Honesty about limits:

- **Your MCP client sends tool results to its LLM provider.** That is the point of the tool — but it means anything in a *tracked* file that redaction doesn't recognize (novel secret formats, proprietary data) will reach whatever LLM your client uses. Redaction is a safety net, not a DLP system.
- **A malicious local process** with your user privileges can do anything this server can and more. The allowlist constrains the AI client, not local malware.
- **git subprocesses**: the server shells out to `git` (a separate process the network guard does not cover). Only local read-only subcommands are invoked — `rev-parse`, `status`, `ls-files`, `check-ignore`, `config --get` — never `fetch`, `pull`, `push`, or `clone`. `GIT_TERMINAL_PROMPT=0` is set so git can never block on a credential prompt.
- **Regex complexity**: JavaScript regexes have no timeout; a pathological pattern could stall a scan until the 10 s deadline check between files. The server caps pattern and line lengths to bound this, and only you (via your assistant) supply patterns.

## Verify it yourself

```bash
# 1. No network calls in the source (expect: only the guard that blocks them)
grep -rn "fetch(\|http\.\|https\.\|axios\|undici" src/

# 2. The kill switch works
node --input-type=module -e "
import { installNetworkGuard } from './dist/security/network-guard.js';
installNetworkGuard();
await fetch('https://example.com');"   # throws: Blocked outbound network call

# 3. No open sockets while the server runs (macOS/Linux)
node dist/index.js & lsof -p $! -i; kill %1   # no output = no sockets

# 4. Locked dependency tree, no install scripts
npm ci --ignore-scripts && npm ls --all
```

## Reporting a vulnerability

Open a GitHub issue (for non-sensitive reports) or contact the maintainer directly. Please include reproduction steps.
