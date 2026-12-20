// Input limits for the editor, paste and share links. They are checked before
// the editor, gutter or renderer sees the text, so a tiny share link that
// inflates to a huge source cannot stall the page.

/** Same cap as the renderer (src/core/program.ts). */
export const MAX_SOURCE_CHARS = 32768;
/** Real slips are under 40 lines. The gutter draws one row per line. */
export const MAX_SOURCE_LINES = 600;
/** UTF-8 worst case for MAX_SOURCE_CHARS. Decompression stops past this. */
export const MAX_SOURCE_BYTES = MAX_SOURCE_CHARS * 4;

/** Counts lines without building an array; stops early once over the limit. */
export function lineCount(source: string, stopAt = MAX_SOURCE_LINES + 1): number {
  let n = 1;
  for (let i = source.indexOf("\n"); i !== -1 && n < stopAt; i = source.indexOf("\n", i + 1)) n++;
  return n;
}

/** Returns a message when the source is too large to edit or render, else null. */
export function sourceTooLarge(source: string): string | null {
  if (source.length > MAX_SOURCE_CHARS)
    return `Source is ${source.length.toLocaleString("en-US")} characters. The limit is ${MAX_SOURCE_CHARS.toLocaleString("en-US")}.`;
  if (lineCount(source) > MAX_SOURCE_LINES) return `Source has more than ${MAX_SOURCE_LINES} lines. The limit is ${MAX_SOURCE_LINES}.`;
  return null;
}
