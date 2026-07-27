import type { GitService } from "./git-service.js";
import type { FileService } from "./file-service.js";
import type { IndexedChunk, IndexMetadata } from "./search-types.js";
import { chunkCode, chunkMarkdown } from "./chunker.js";

export interface RepoChunks {
  chunks: IndexedChunk[];
  metadata: IndexMetadata;
}

/**
 * Read every git-visible text file of a repository and turn it into search
 * chunks (markdown by section, code by line window). Shared by the
 * search_documentation tool and the eval harness.
 */
export async function collectRepoChunks(
  gitService: GitService,
  fileService: FileService,
  repoPath: string,
  maxIndexFiles: number,
): Promise<RepoChunks> {
  const allFiles = (await gitService.listFiles(repoPath)).filter((f) =>
    fileService.isTextCandidate(f),
  );
  const truncated = allFiles.length > maxIndexFiles;
  const files = truncated ? allFiles.slice(0, maxIndexFiles) : allFiles;

  const chunks: IndexedChunk[] = [];
  let indexedFiles = 0;
  let skippedFiles = 0;

  for (const relativePath of files) {
    const result = await fileService.readTextFile(repoPath, relativePath);
    if (!result.ok) {
      skippedFiles++;
      continue;
    }

    const kind = fileService.classify(relativePath);
    if (kind === "documentation") {
      const { title, body } = fileService.parseFrontMatter(result.content);
      for (const chunk of chunkMarkdown(body)) {
        chunks.push({
          filePath: relativePath,
          title: title ?? relativePath,
          text: chunk.text,
          startLine: chunk.startLine,
          endLine: chunk.endLine,
          type: "documentation",
        });
      }
    } else {
      for (const chunk of chunkCode(result.content)) {
        chunks.push({
          filePath: relativePath,
          title: relativePath,
          text: chunk.text,
          startLine: chunk.startLine,
          endLine: chunk.endLine,
          type: "code",
        });
      }
    }
    indexedFiles++;
  }

  return {
    chunks,
    metadata: {
      fileCount: indexedFiles,
      chunkCount: chunks.length,
      skippedFiles,
      truncated,
    },
  };
}
