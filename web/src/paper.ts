import { DOTS_PER_STEP, MAX_PRINT_MS, STEP_MS } from "./config";

export type Bitmap = { width: number; height: number; data: Uint8Array };
export type PaperWidth = 58 | 80;

// Ink colour. Non-ink pixels stay transparent so the paper tone shows through.
const INK = [28, 26, 25];

/** Printable dots across at 203 dpi. */
export const DOTS = { 58: 384, 80: 576 } as const;
/** Blank paper on each side of the printable area: (58-48)/2 mm and (80-72)/2 mm. */
export const MARGIN_DOTS = { 58: 40, 80: 32 } as const;

/** Returns true when dot (x, y) is black. Adapts to the renderer's bitmap layout. */
export type InkReader = (bitmap: Bitmap) => (x: number, y: number) => boolean;

/**
 * Default reader: packed 1 bit per dot, MSB first, rows padded to whole bytes
 * (the ESC/POS raster layout). Falls back to 1 byte per dot when the buffer is that size.
 */
export const readInk: InkReader = (b) => {
  const rowBytes = Math.ceil(b.width / 8);
  if (b.data.length === b.width * b.height) {
    return (x, y) => b.data[y * b.width + x] !== 0;
  }
  if (b.data.length === b.width * b.height * 4) {
    // RGBA: dark means ink.
    return (x, y) => b.data[(y * b.width + x) * 4] < 128;
  }
  return (x, y) => (b.data[y * rowBytes + (x >> 3)] & (0x80 >> (x & 7))) !== 0;
};

export function bitmapToImageData(b: Bitmap): ImageData {
  const img = new ImageData(Math.max(1, b.width), Math.max(1, b.height));
  const ink = readInk(b);
  const px = img.data;
  for (let y = 0; y < b.height; y++) {
    for (let x = 0; x < b.width; x++) {
      if (ink(x, y)) {
        const i = (y * b.width + x) * 4;
        px[i] = INK[0];
        px[i + 1] = INK[1];
        px[i + 2] = INK[2];
        px[i + 3] = 255;
      }
    }
  }
  return img;
}

export type Scale = {
  /** CSS px per dot. */
  css: number;
  /** Device px per dot. A whole number when exact. */
  device: number;
  /** True when every printer dot is a whole square of device pixels. */
  exact: boolean;
};

/** Room kept on each side of a whole paper strip, in CSS px. */
const GUTTER = 12;
/** Below this many CSS px per dot, body text is too small to read. */
const MIN_CSS = 0.6;

/**
 * Pick the display scale for a paper width. The paper never scrolls sideways.
 *
 * 1. The whole paper, blank margins included, at the largest whole number of
 *    device px per dot that fits. On a desktop that is 1 CSS px per dot.
 * 2. If the whole paper does not fit at a readable size: the printable area alone,
 *    edge to edge. Only blank margin is cropped. A phone at DPR 3 shows 80 mm at
 *    2 device px per dot this way.
 * 3. If that does not fit either (80 mm in a narrow DPR 1 window): a smooth fit.
 */
export function pickScale(availableCss: number, dpr: number, width: PaperWidth = 80): Scale {
  const dots = DOTS[width];
  const paper = dots + 2 * MARGIN_DOTS[width];
  const most = Math.max(1, Math.round(dpr));
  for (let device = most; device >= 1 && device / dpr >= MIN_CSS; device--) {
    const css = device / dpr;
    if (paper * css <= availableCss - 2 * GUTTER) return { css, device, exact: true };
  }
  for (let device = most; device >= 1 && device / dpr >= MIN_CSS; device--) {
    const css = device / dpr;
    if (dots * css <= availableCss) return { css, device, exact: true };
  }
  const css = Math.min(1, availableCss / dots);
  return { css, device: css * dpr, exact: false };
}

/** Width of the paper strip on screen, in CSS px. Blank margin is cropped when the screen is too narrow for it. */
export function paperCss(width: PaperWidth, scale: Scale, availableCss = Infinity) {
  const whole = (DOTS[width] + 2 * MARGIN_DOTS[width]) * scale.css;
  if (whole <= availableCss - 2 * GUTTER) return whole;
  // Too narrow for the whole strip: it runs from edge to edge, with no sliver of desk beside it.
  return Math.min(whole, Math.max(DOTS[width] * scale.css, availableCss));
}

/**
 * Where the printer body and the paper sit in a stage `room` CSS px wide.
 * index.html holds the same math for the first paint, before this module
 * loads. test/page.test.ts compares the two.
 */
export function rig(room: number, dpr: number, w: PaperWidth) {
  const snap = (v: number) => Math.round(v * dpr) / dpr;
  const scale = pickScale(room, dpr, w);
  const paperW = snap(paperCss(w, scale, room));
  // The printer keeps one body size for both papers. When an 80 mm strip cannot
  // sit inside the stage with a body around it, the body runs off both edges.
  const paper80 = paperCss(80, pickScale(room, dpr, 80), room);
  const fits = paper80 + 2 * 20 <= room - 16;
  const pad = Math.min(28, (room - 16 - paper80) / 2);
  const bleed = fits ? 0 : 24;
  const bodyW = snap(fits ? paper80 + 2 * pad : room + 2 * bleed);
  const rigX = snap((room - bodyW) / 2);
  return { scale, paperW, bodyW, bleed, rigX };
}

/**
 * How a print is stepped. The strip leaves the slot in equal jumps, never a glide.
 * Long slips take bigger jumps (whole 1 mm units) so no print runs past MAX_PRINT_MS.
 */
export function printPlan(lengthDots: number): { stepDots: number; steps: number; ms: number } {
  const mostSteps = Math.floor(MAX_PRINT_MS / STEP_MS);
  let stepDots = DOTS_PER_STEP;
  if (Math.ceil(lengthDots / stepDots) > mostSteps) stepDots = Math.ceil(lengthDots / mostSteps / 8) * 8;
  const steps = Math.max(1, Math.ceil(lengthDots / stepDots));
  return { stepDots, steps, ms: steps * STEP_MS };
}

/** Blank paper above the first row. CSS px. */
const LEAD_PX = 14;
/** How much of that stays inside the printer, so the cut edge at the top never shows. CSS px. */
const TUCK_PX = 6;
/** Blank paper under the last row, down to the cut edge. CSS px. */
const TAIL_PX = 24;

type Mode = "print" | "instant";
export type PaperState = "empty" | "printing" | "hanging";

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The paper strip under the printer slot. The canvas holds the renderer bitmap at
 * its native size, one canvas pixel per printer dot.
 *
 * Nothing here takes part in page layout. The strip is absolutely positioned in
 * the chute and moves only by `transform`, so a print cannot move anything else.
 * The chute is the only scroller. Its run gets its full length once, before the
 * first step of a print. The printer is outside it and never scrolls.
 */
export class Paper {
  readonly el: HTMLElement;
  private scene: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bitmap: Bitmap | null = null;
  private paperWidth: PaperWidth = 80;
  private scale: Scale = { css: 1, device: 1, exact: true };
  private room = 0;
  private dpr = 1;
  private raf = 0;
  private settleTimer = 0;
  /** Laid-out strip: left edge in the stage, width, full height, and the length that hangs out. CSS px. */
  private geo = { x: 0, w: 0, h: 0, hang: 0 };
  state: PaperState = "empty";
  onState: (state: PaperState, was: PaperState) => void = () => {};

  constructor(scene: HTMLElement) {
    this.scene = scene;
    this.el = scene.querySelector(".slip") as HTMLElement;
    this.canvas = scene.querySelector("canvas.ink") as HTMLCanvasElement;
    this.ctx = this.canvas.getContext("2d")!;
  }

  /** The stage changed size, or the selected paper width did. Lays the printer and strip out again. */
  fit(room: number, dpr: number, width: PaperWidth) {
    this.room = room;
    this.dpr = dpr;
    if (!this.bitmap) this.paperWidth = width;
    this.layout();
  }

  get currentScale() {
    return this.scale;
  }

  get printing() {
    return this.state === "printing";
  }

  private snap(v: number) {
    return Math.round(v * this.dpr) / this.dpr;
  }

  show(bitmap: Bitmap, paperWidth: PaperWidth, mode: Mode) {
    const still = reducedMotion();
    this.stop();
    if (mode === "print" && this.state !== "empty" && !still) this.dropGhost("dropped");
    this.bitmap = bitmap;
    this.paperWidth = paperWidth;
    this.canvas.width = Math.max(1, bitmap.width);
    this.canvas.height = Math.max(1, bitmap.height);
    this.ctx.putImageData(bitmapToImageData(bitmap), 0, 0);
    this.el.classList.remove("settle", "appear");
    this.layout();
    if (mode === "print" && !still) {
      this.feed();
      return;
    }
    this.reveal(Infinity);
    if (mode === "print") {
      // Reduced motion: no feed. The slip fades in where it hangs.
      void this.el.offsetWidth;
      this.el.classList.add("appear");
    }
    this.scene.dataset.printMs = "0";
    this.setState("hanging");
  }

  /** Jump to the end of the print. */
  skip() {
    if (this.state !== "printing") return;
    this.stop();
    this.reveal(Infinity);
    this.setState("hanging");
  }

  /** Tear the hanging slip off. The printer is left empty. */
  tear(): boolean {
    if (this.state !== "hanging") return false;
    this.dropGhost("pulled");
    this.empty();
    return true;
  }

  /** Empty printer: nothing hangs from the slot. A slip that was there falls away. */
  clear() {
    if (this.state !== "empty") this.dropGhost("dropped");
    this.empty();
  }

  private empty() {
    this.stop();
    this.bitmap = null;
    this.el.classList.remove("settle", "appear");
    this.setState("empty");
    this.layout();
  }

  private setState(state: PaperState) {
    const was = this.state;
    this.state = state;
    this.scene.dataset.state = state;
    if (was !== state) this.onState(state, was);
  }

  /** Puts `px` of the strip below the slot. Transform only. */
  private reveal(px: number) {
    const hidden = Math.max(0, this.geo.hang - px);
    this.el.style.setProperty("--y", `${-this.snap(hidden)}px`);
  }

  private feed() {
    const css = this.scale.css;
    const hang = this.geo.hang;
    const plan = printPlan(Math.ceil(hang / css));
    const stepPx = plan.stepDots * css;
    // State first: the hanging state has a press transition that must not ease the feed.
    this.setState("printing");
    this.reveal(0);
    const t0 = performance.now();
    let shown = 0;
    const tick = (now: number) => {
      // +4 ms keeps a frame's timestamp clear of a step boundary, so no step lands a frame late.
      const step = Math.min(plan.steps, Math.max(0, 1 + Math.floor((now - t0 + 4) / STEP_MS)));
      if (step !== shown) {
        shown = step;
        this.reveal(step * stepPx);
      }
      if (step >= plan.steps) {
        this.raf = 0;
        this.scene.dataset.printMs = String(Math.round(performance.now() - t0));
        this.scene.dataset.printSteps = String(plan.steps);
        this.el.classList.add("settle");
        this.settleTimer = window.setTimeout(() => this.el.classList.remove("settle"), 260);
        this.setState("hanging");
        return;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearTimeout(this.settleTimer);
  }

  /**
   * The slip that was hanging leaves. A copy of it falls away while the real strip
   * is free for the next print. The copy keeps its own size, is out of flow, and is
   * removed when its animation ends.
   */
  private dropGhost(how: "dropped" | "pulled") {
    if (!this.bitmap || reducedMotion()) return;
    const ghost = this.el.cloneNode(true) as HTMLElement;
    for (const a of ["id", "tabindex", "role", "aria-label", "title"]) ghost.removeAttribute(a);
    ghost.setAttribute("aria-hidden", "true");
    ghost.classList.remove("settle", "appear");
    ghost.classList.add("ghost", how);
    ghost.style.setProperty("--slip-x", `${this.geo.x}px`);
    ghost.style.width = `${this.geo.w}px`;
    ghost.style.height = `${this.geo.h}px`;
    (ghost.querySelector("canvas") as HTMLCanvasElement).getContext("2d")!.drawImage(this.canvas, 0, 0);
    this.el.parentElement!.insertBefore(ghost, this.el);
    const done = () => ghost.remove();
    ghost.addEventListener("animationend", done, { once: true });
    setTimeout(done, 800);
  }

  private layout() {
    const w = this.paperWidth;
    const room = this.room;
    const { scale, paperW, bodyW, bleed, rigX } = rig(room, this.dpr, w);
    this.scale = scale;
    const s = scale.css;
    const b = this.bitmap;
    const style = this.scene.style;
    const inkW = DOTS[w] * s;
    const inkH = (b ? b.height : 0) * s;
    this.geo = {
      x: rigX + this.snap((bodyW - paperW) / 2),
      w: paperW,
      h: this.snap(LEAD_PX + inkH + TAIL_PX),
      hang: b ? this.snap(LEAD_PX + inkH + TAIL_PX - TUCK_PX) : 0,
    };
    style.setProperty("--paper-w", `${paperW}px`);
    style.setProperty("--body-w", `${bodyW}px`);
    style.setProperty("--bleed", `${bleed}px`);
    style.setProperty("--rig-x", `${rigX}px`);
    style.setProperty("--slip-x", `${this.geo.x}px`);
    style.setProperty("--slip-h", `${this.geo.h}px`);
    style.setProperty("--hang", `${this.geo.hang}px`);
    style.setProperty("--tuck", `${TUCK_PX}px`);
    this.canvas.style.width = `${inkW}px`;
    this.canvas.style.height = `${inkH}px`;
    // By transform, like the strip: the ink's layout box never moves.
    this.canvas.style.transform = `translate(${this.snap((paperW - inkW) / 2)}px, ${LEAD_PX}px)`;
    this.canvas.classList.toggle("smooth", !this.scale.exact);
    this.scene.dataset.width = String(w);
    if (this.state !== "printing") this.reveal(Infinity);
  }
}
