export interface TextChunk {
  text: string;
  /** 1-based, inclusive. */
  startLine: number;
  endLine: number;
}

const MAX_CHUNK_CHARS = 4000;
const CODE_WINDOW_LINES = 60;
const CODE_OVERLAP_LINES = 10;
const HEADING_RE = /^#{1,3}\s/;

function emit(
  chunks: TextChunk[],
  lines: string[],
  start: number,
  end: number,
): void {
  if (end <= start) return;
  const text = lines.slice(start, end).join("\n").trim();
  if (!text) return;
  chunks.push({ text, startLine: start + 1, endLine: end });
}

/**
 * Split markdown into heading-delimited sections so search hits map to a
 * coherent piece of documentation. Oversized sections are subdivided.
 */
export function chunkMarkdown(content: string): TextChunk[] {
  const lines = content.split("\n");
  const chunks: TextChunk[] = [];
  let sectionStart = 0;
  let sectionChars = 0;

  for (let i = 0; i < lines.length; i++) {
    const startsNewSection =
      i > sectionStart && HEADING_RE.test(lines[i]) && sectionChars > 200;
    const oversized = sectionChars > MAX_CHUNK_CHARS;
    if (startsNewSection || oversized) {
      emit(chunks, lines, sectionStart, i);
      sectionStart = i;
      sectionChars = 0;
    }
    sectionChars += lines[i].length + 1;
  }
  emit(chunks, lines, sectionStart, lines.length);
  return chunks;
}

/**
 * Fixed sliding windows for code and other plain text; the overlap keeps
 * matches that straddle a boundary findable.
 */
export function chunkCode(content: string): TextChunk[] {
  const lines = content.split("\n");
  const chunks: TextChunk[] = [];
  let start = 0;

  while (start < lines.length) {
    let end = Math.min(start + CODE_WINDOW_LINES, lines.length);
    // Respect the char budget for files with very long lines.
    let chars = 0;
    for (let i = start; i < end; i++) {
      chars += lines[i].length + 1;
      if (chars > MAX_CHUNK_CHARS) {
        end = Math.max(start + 1, i);
        break;
      }
    }
    emit(chunks, lines, start, end);
    if (end >= lines.length) break;
    // Full windows overlap so boundary matches stay findable; char-truncated
    // windows advance without overlap so progress is guaranteed.
    start = end === start + CODE_WINDOW_LINES ? end - CODE_OVERLAP_LINES : end;
  }
  return chunks;
}
