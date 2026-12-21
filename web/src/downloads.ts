import type { RenderResult } from "../../src/index";
import { printIssues } from "../../src/cli/format";

export type Download = { filename: string; mime: string; bytes: Uint8Array };

function stem(name: string, width: number) {
  const safe = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "slip";
  return `${safe}-${width}mm`;
}

/** What the page knows about a render besides the result itself. */
export type JobState = { playing: boolean; pending: boolean };

/**
 * True only when this exact result may be saved as .bin or .png. It blocks the
 * same things the CLI refuses to print (src/cli/format.ts printIssues): errors,
 * unknown-component placeholders, blank slips and empty ESC/POS jobs. It also
 * blocks a half-typed Playback program and an edit that has not rendered yet.
 */
export function downloadable(result: RenderResult | null, job: JobState): result is RenderResult {
  if (!result || job.playing || job.pending) return false;
  return result.ok && result.escpos.length > 0 && printIssues(result).length === 0;
}

/** Why downloads are off, for the proof panel. Null when they are on. */
export function blockReason(result: RenderResult | null, job: JobState): string | null {
  if (job.playing) return "none while playing";
  if (job.pending) return "none, rendering…";
  if (!result) return "none";
  if (downloadable(result, job)) return null;
  return "none, fix errors";
}

/** Issues that block printing but are not in result.issues, e.g. a blank slip. */
export function extraBlockers(result: RenderResult): RenderResult["issues"] {
  return printIssues(result).filter((i) => !result.issues.includes(i));
}

/** The .bin filename for a slip name at a width, e.g. receipt-58mm.bin. */
export function binName(name: string, width: number): string {
  return `${stem(name, width)}.bin`;
}

/** The exact bytes a printer would get: the renderer's ESC/POS job, untouched. */
export function escposDownload(result: RenderResult, name: string): Download {
  return { filename: binName(name, result.width), mime: "application/octet-stream", bytes: result.escpos };
}

/** The renderer's own PNG of the bitmap. */
export function pngDownload(result: RenderResult, name: string): Download {
  return { filename: `${stem(name, result.width)}.png`, mime: "image/png", bytes: result.png };
}

export function saveDownload(d: Download) {
  const url = URL.createObjectURL(new Blob([d.bytes as BlobPart], { type: d.mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = d.filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
