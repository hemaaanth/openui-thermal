import type { RenderResult } from "../../src/index";
import { printIssues } from "../../src/cli/format";

/** What the page knows about a render besides the result itself. */
export type JobState = { playing: boolean; pending: boolean };

/**
 * True only when this exact result may go to a printer. It blocks the
 * same things the CLI refuses to print (src/cli/format.ts printIssues): errors,
 * unknown-component placeholders, blank slips and empty ESC/POS jobs. It also
 * blocks a half-typed Playback program and an edit that has not rendered yet.
 */
export function downloadable(result: RenderResult | null, job: JobState): result is RenderResult {
  if (!result || job.playing || job.pending) return false;
  return result.ok && result.escpos.length > 0 && printIssues(result).length === 0;
}

/** Why the result is held back. Null when it may print. */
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
