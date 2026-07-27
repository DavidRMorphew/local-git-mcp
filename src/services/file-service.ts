import { open } from "node:fs/promises";
import { join } from "node:path";
import picomatch from "picomatch";

export type FileKind = "documentation" | "code";

export interface TextFileResult {
  ok: true;
  content: string;
}

export interface SkippedFileResult {
  ok: false;
  reason: "too-large" | "binary" | "unreadable";
}

export type ReadResult = TextFileResult | SkippedFileResult;

export interface FrontMatterResult {
  title?: string;
  /** Content with any leading YAML front matter removed. */
  body: string;
}

const DOC_NAME_RE =
  /(^|\/)(readme[^/]*|contributing[^/]*|changelog[^/]*|license[^/]*|notice[^/]*|code_of_conduct[^/]*|llms(-full)?\.txt)$/i;
const DOC_EXT_RE = /\.(md|mdx|markdown|rst|adoc|txt)$/i;

/** Obvious non-text or low-value files that are never read or indexed. */
const SKIP_EXT_RE =
  /\.(png|jpe?g|gif|webp|avif|ico|icns|bmp|tiff?|svgz|pdf|zip|gz|tgz|bz2|xz|7z|rar|jar|war|class|exe|dll|so|dylib|a|o|bin|dat|woff2?|ttf|otf|eot|mp3|mp4|mov|avi|mkv|webm|wav|flac|ogg|sqlite3?|db|realm|parquet|pyc|pyo|wasm|node|min\.js|min\.css|map|lock|lockb|snap|pack|idx|DS_Store)$/i;

const SKIP_NAME_RE = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|uv\.lock|Cargo\.lock|composer\.lock|Gemfile\.lock|go\.sum)$/i;

export class FileService {
  constructor(private readonly maxFileBytes: number) {}

  isDocumentationFile(relativePath: string): boolean {
    return DOC_NAME_RE.test(relativePath) || DOC_EXT_RE.test(relativePath);
  }

  /** Files worth reading as text at all (docs, code, config alike). */
  isTextCandidate(relativePath: string): boolean {
    return !SKIP_EXT_RE.test(relativePath) && !SKIP_NAME_RE.test(relativePath);
  }

  classify(relativePath: string): FileKind {
    return this.isDocumentationFile(relativePath) ? "documentation" : "code";
  }

  /**
   * Filter repo-relative paths by a user-supplied glob. Patterns without a
   * slash match basenames anywhere in the tree, so "*.ts" behaves like
   * "**\/*.ts" instead of silently matching only the repo root.
   */
  filterByPattern(relativePaths: string[], pattern?: string): string[] {
    if (!pattern || !pattern.trim()) return relativePaths;
    const isMatch = picomatch(pattern.trim(), {
      dot: true,
      nocase: true,
      matchBase: !pattern.includes("/"),
    });
    return relativePaths.filter((p) => isMatch(p));
  }

  /**
   * Read a repo file defensively: skip anything over the size cap and
   * anything that sniffs as binary (NUL byte in the first 8 KiB).
   */
  async readTextFile(repoPath: string, relativePath: string): Promise<ReadResult> {
    const fullPath = join(repoPath, relativePath);
    let handle;
    try {
      handle = await open(fullPath, "r");
    } catch {
      return { ok: false, reason: "unreadable" };
    }
    try {
      const stats = await handle.stat();
      if (stats.size > this.maxFileBytes) {
        return { ok: false, reason: "too-large" };
      }
      const sniffLength = Math.min(stats.size, 8192);
      if (sniffLength > 0) {
        const sniff = Buffer.alloc(sniffLength);
        await handle.read(sniff, 0, sniffLength, 0);
        if (sniff.includes(0)) {
          return { ok: false, reason: "binary" };
        }
      }
      const buffer = Buffer.alloc(stats.size);
      let bytesRead = 0;
      if (stats.size > 0) {
        ({ bytesRead } = await handle.read(buffer, 0, stats.size, 0));
      }
      return { ok: true, content: buffer.subarray(0, bytesRead).toString("utf-8") };
    } catch {
      return { ok: false, reason: "unreadable" };
    } finally {
      await handle.close();
    }
  }

  /**
   * Minimal YAML front matter handling: extract a title when present and
   * strip the front matter block from the body. Intentionally not a full
   * YAML parser — one less dependency to audit.
   */
  parseFrontMatter(content: string): FrontMatterResult {
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content);
    if (!match) return { body: content };
    const titleMatch = /^title:\s*["']?(.+?)["']?\s*$/m.exec(match[1]);
    return {
      title: titleMatch?.[1],
      body: content.slice(match[0].length),
    };
  }

  /**
   * Deterministic ordering for fetch_documentation: llms.txt and the root
   * README first, then docs/, then other project docs, then the rest.
   */
  prioritizeDocumentation(relativePaths: string[]): string[] {
    const score = (p: string): number => {
      const lower = p.toLowerCase();
      const isRoot = !lower.includes("/");
      const base = lower.split("/").pop() ?? lower;
      if (isRoot && /^llms(-full)?\.txt$/.test(base)) return 0;
      if (isRoot && base.startsWith("readme")) return 1;
      if (/^docs?\//.test(lower) && base.startsWith("readme")) return 2;
      if (/^(docs?|documentation)\//.test(lower)) return 3;
      if (isRoot && /^(contributing|changelog|architecture|security)/.test(base))
        return 4;
      if (base.startsWith("readme")) return 5;
      return 6;
    };
    const depth = (p: string) => p.split("/").length;
    return [...relativePaths].sort(
      (a, b) =>
        score(a) - score(b) || depth(a) - depth(b) || a.localeCompare(b),
    );
  }
}
