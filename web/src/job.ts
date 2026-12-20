import type { PaperWidth, RenderResult } from "../../src/index";
import { blockReason, downloadable } from "./downloads";
import { normalizeNewlines } from "./limits";

/**
 * The page's print job: the current source and width, and the last render.
 *
 * One rule decides downloads: the last render must be of exactly the current
 * source at the current width, and nothing may be typing or waiting to render.
 * Any path that changes the source (edit, gallery, share link, rejected link,
 * Playback) or the width makes an older render stale at once, with no extra
 * bookkeeping at each call site.
 */
export class PrintJob {
  /** The program the page is about: the editor text, or the full program during Playback. */
  source = "";
  width: PaperWidth = 80;
  playing = false;
  /** An edit is waiting for its debounced render. */
  pending = false;
  private last: { source: string; width: PaperWidth; result: RenderResult } | null = null;

  setSource(source: string) {
    this.source = normalizeNewlines(source);
  }
  /** Editor input: new source, render not yet started. */
  edit(source: string) {
    this.setSource(source);
    this.pending = true;
  }
  setWidth(width: PaperWidth) {
    this.width = width;
  }
  startPlay(source: string) {
    this.setSource(source);
    this.playing = true;
    this.pending = false;
  }
  stopPlay() {
    this.playing = false;
  }
  /** A render finished. Partial Playback renders land here too; they never match the full source. */
  rendered(source: string, width: PaperWidth, result: RenderResult) {
    this.last = { source: normalizeNewlines(source), width, result };
    if (this.last.source === this.source) this.pending = false;
  }
  /** Source over the limits, or a rejected share link: nothing is rendered and nothing is offered. */
  reject(source = "") {
    this.setSource(source);
    this.last = null;
    this.pending = false;
  }
  /** The last render, if it is of the current source and width. */
  get current(): RenderResult | null {
    const l = this.last;
    return l && l.source === this.source && l.width === this.width ? l.result : null;
  }
  /** The result that may be saved as .png or .bin, or null. */
  download(): RenderResult | null {
    const r = this.current;
    return downloadable(r, { playing: this.playing, pending: this.pending }) ? r : null;
  }
  /** Why downloads are off, or null when they are on. */
  reason(): string | null {
    const flags = { playing: this.playing, pending: this.pending };
    if (this.last && !this.current && !this.playing) return "none, rendering…";
    return blockReason(this.current, flags);
  }
}
