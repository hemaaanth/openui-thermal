export const DOTS_PER_MM = 8;
export const WARN_HEIGHT_MM = 300;
export const DEFAULT_MAX_HEIGHT_MM = 600;
export const MAX_HEIGHT_ROWS = 16384;
export const HARD_MAX_HEIGHT_MM = MAX_HEIGHT_ROWS / DOTS_PER_MM;
export const DEFAULT_TIMEOUT_MS = 2000;

export type PaperWidth = 58 | 80;
export const PAPER: Record<
  PaperWidth,
  { dots: number; cols: number; mm: number }
> = {
  58: { dots: 384, cols: 32, mm: 58 },
  80: { dots: 576, cols: 48, mm: 80 },
};
/** Rows run top to bottom, ceil(width / 8) bytes per row. MSB on the left, 1 = black. */
export interface Bitmap1 {
  width: number;
  height: number;
  data: Uint8Array;
}
export interface SlipIssue {
  severity: "error" | "warning";
  message: string;
  line?: number;
  column?: number;
  component?: string;
}
export interface RenderOptions {
  width?: PaperWidth;
  cut?: "full" | "partial" | "none";
  feedLines?: number;
  dither?: "floyd-steinberg" | "ordered" | "threshold";
  partial?: boolean;
  /** Non-positive or non-finite values use DEFAULT_TIMEOUT_MS. */
  timeoutMs?: number;
  /** Printable raster height, excluding feed. Defaults to 600 mm. */
  maxHeightMm?: number;
  loadImage?: (
    src: string,
  ) => Promise<{ width: number; height: number; gray: Uint8Array } | null>;
}
export interface RenderResult {
  ok: boolean;
  issues: SlipIssue[];
  width: PaperWidth;
  bitmap: Bitmap1;
  heightMm: number;
  /** Empty whenever ok is false. */
  escpos: Uint8Array;
  png: Uint8Array;
}
