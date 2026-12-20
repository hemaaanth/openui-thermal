import { DOTS_PER_MM, PRINT_MM_PER_SECOND } from "./config";

export type Bitmap = { width: number; height: number; data: Uint8Array };

// Ink colour. Non-ink pixels stay transparent so the paper tone shows through.
const INK = [28, 26, 25];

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
  /** Device px per dot. Integer when exact. */
  device: number;
  exact: boolean;
};

/**
 * Pick the display scale. The rule: never shrink the paper below one CSS px per
 * dot, and always draw each dot as a whole number of device pixels. On a screen
 * narrower than the paper, the paper keeps this scale and pans sideways inside
 * the stage instead of shrinking into unreadable text.
 */
export function pickScale(availableCss: number, dpr: number): Scale {
  const paperDots = 640; // 80 mm paper: 576 printable dots plus 4 mm blank margins
  const cap = availableCss - 16;
  // Whole CSS px per dot, at least 1.
  const n = Math.max(1, Math.floor(cap / paperDots));
  const device = n * dpr;
  if (Number.isInteger(device)) return { css: n, device, exact: true };
  // Fractional DPR (for example 1.25 or 1.5): round to whole device px. Round up
  // when the larger paper still fits, otherwise down, but never below 1 device px.
  const up = Math.ceil(device);
  if ((up / dpr) * paperDots <= cap) return { css: up / dpr, device: up, exact: true };
  const down = Math.max(1, Math.floor(device));
  return { css: down / dpr, device: down, exact: true };
}

/** Whole paper (printable dots plus blank margins) in CSS px at this scale. */
export function paperCss(width: 58 | 80, scale: Scale) {
  return (width === 58 ? 384 + 80 : 576 + 64) * scale.css;
}

type Mode = "print" | "instant" | "follow";

/**
 * The paper strip under the printer slot. The canvas holds the renderer bitmap at
 * its native size, one canvas pixel per printer dot, scaled with nearest neighbour.
 */
export class Paper {
  readonly el: HTMLElement;
  private feed: HTMLElement;
  private sheet: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bitmap: Bitmap | null = null;
  private paperWidth: 58 | 80 = 80;
  private scale: Scale = { css: 1, device: 1, exact: true };
  private revealed = 0;
  private target = 0;
  private final = true;
  private raf = 0;
  private last = 0;
  onState: (state: "idle" | "printing" | "done") => void = () => {};

  constructor(host: HTMLElement) {
    this.el = host;
    this.feed = host.querySelector(".feed") as HTMLElement;
    this.sheet = host.querySelector(".sheet") as HTMLElement;
    this.canvas = host.querySelector("canvas.ink") as HTMLCanvasElement;
    this.ctx = this.canvas.getContext("2d")!;
  }

  setScale(scale: Scale) {
    this.scale = scale;
    this.layout();
  }

  get currentScale() {
    return this.scale;
  }

  get printing() {
    return this.raf !== 0;
  }

  show(bitmap: Bitmap, paperWidth: 58 | 80, mode: Mode) {
    const changedWidth = paperWidth !== this.paperWidth;
    this.bitmap = bitmap;
    this.paperWidth = paperWidth;
    this.canvas.width = Math.max(1, bitmap.width);
    this.canvas.height = Math.max(1, bitmap.height);
    this.ctx.putImageData(bitmapToImageData(bitmap), 0, 0);
    this.target = bitmap.height;
    if (mode === "instant") {
      this.final = true;
      this.revealed = bitmap.height;
      this.stop();
      this.layout();
      this.onState("done");
      return;
    }
    if (mode === "print") {
      this.final = true;
      this.revealed = 0;
    } else {
      // follow: keep what is already out of the slot, wait for more.
      this.final = false;
      if (changedWidth) this.revealed = 0;
      this.revealed = Math.min(this.revealed, bitmap.height);
    }
    this.layout();
    this.start();
  }

  /** Playback ended: let the paper finish and tear. */
  finish(bitmap?: Bitmap) {
    if (bitmap && this.bitmap) this.show(bitmap, this.paperWidth, "follow");
    this.final = true;
    if (!this.raf) this.start();
  }

  skip() {
    if (!this.bitmap) return;
    this.revealed = this.target;
    if (!this.final) {
      this.layout();
      return;
    }
    this.stop();
    this.layout();
    this.onState("done");
  }

  private start() {
    this.stop();
    this.el.classList.remove("torn");
    this.onState("printing");
    this.last = performance.now();
    const speed = PRINT_MM_PER_SECOND * DOTS_PER_MM; // dots per second
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      // Advance in 8-dot bands, like a head stepping the paper.
      const next = Math.min(this.target, this.revealed + speed * dt);
      this.revealed = next;
      this.layout(true);
      if (this.revealed >= this.target && this.final) {
        this.raf = 0;
        this.layout();
        this.onState("done");
        return;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private layout(stepped = false) {
    const s = this.scale.css;
    const b = this.bitmap;
    const dotsWide = b ? b.width : this.paperWidth === 58 ? 384 : 576;
    const marginDots = this.paperWidth === 58 ? 40 : 32; // (58-48)/2 mm and (80-72)/2 mm
    const root = ((this.el.closest(".machine") as HTMLElement | null) ?? this.el).style;
    root.setProperty("--dot-scale", String(s));
    root.setProperty("--paper-w", `${(dotsWide + 2 * marginDots) * s}px`);
    root.setProperty("--margin", `${marginDots * s}px`);
    this.canvas.style.width = `${dotsWide * s}px`;
    this.canvas.style.height = `${(b ? b.height : 0) * s}px`;
    const rows = stepped ? Math.floor(this.revealed / 8) * 8 : this.revealed;
    const done = b !== null && this.final && this.revealed >= this.target;
    this.el.classList.toggle("torn", done);
    this.el.classList.toggle("feeding", !done);
    this.feed.style.height = done ? "auto" : `${rows * s}px`;
    this.sheet.dataset.width = String(this.paperWidth);
  }
}
