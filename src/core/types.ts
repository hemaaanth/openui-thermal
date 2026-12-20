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
  timeoutMs?: number;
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
  escpos: Uint8Array;
  png: Uint8Array;
}
