import { readProgram, SourceError } from "./program.js";
import {
  DEFAULT_MAX_HEIGHT_MM,
  DEFAULT_TIMEOUT_MS,
  DOTS_PER_MM,
  PAPER,
  WARN_HEIGHT_MM,
  type PaperWidth,
  type RenderOptions,
  type RenderResult,
  type SlipIssue,
} from "./types.js";
import { bitmapToPng, prepareEscpos } from "./bytes.js";
import { Layout } from "./layout.js";
import { Paper } from "./paper.js";
export * from "./types.js";
export * from "./library.js";
export { bitmapToPng, encodeEscpos, decodeEscpos } from "./bytes.js";

export async function renderSlip(
  source: string,
  options: RenderOptions = {},
): Promise<RenderResult> {
  const issues: SlipIssue[] = [];
  let width: PaperWidth = 80;
  try {
    const {
      width: requestedWidth = 80,
      cut,
      feedLines,
      timeoutMs = DEFAULT_TIMEOUT_MS,
      maxHeightMm = DEFAULT_MAX_HEIGHT_MM,
      partial = false,
      dither,
      loadImage,
    } = options;
    if (requestedWidth !== 58 && requestedWidth !== 80)
      throw Error("width must be 58 or 80");
    width = requestedWidth;
    const encode = prepareEscpos({ cut, feedLines });
    if (!Number.isFinite(maxHeightMm) || maxHeightMm <= 0)
      throw Error("maxHeightMm must be a positive finite number");
    if (
      dither !== undefined &&
      dither !== "floyd-steinberg" &&
      dither !== "ordered" &&
      dither !== "threshold"
    )
      throw Error("dither must be floyd-steinberg, ordered or threshold");
    if (typeof partial !== "boolean") throw Error("partial must be a boolean");
    if (loadImage !== undefined && typeof loadImage !== "function")
      throw Error("loadImage must be a function");
    const timeout =
      Number.isFinite(timeoutMs) && timeoutMs > 0
        ? timeoutMs
        : DEFAULT_TIMEOUT_MS;
    const end = performance.now() + timeout;
    const check = () => {
      if (performance.now() >= end) throw Error("Render timed out");
    };
    const paper = new Paper(PAPER[width].dots, check);
    check();
    const root = readProgram(source, partial, issues, check);
    const layout = new Layout(
      paper,
      { partial, dither, loadImage },
      issues,
      end,
    );
    const y = await layout.draw(root, 0, 8, paper.width);
    const bitmap = paper.finish(y + 8);
    const heightMm = bitmap.height / DOTS_PER_MM;
    if (heightMm > maxHeightMm)
      issues.push({
        severity: "error",
        message: `Slip height ${heightMm} mm exceeds the limit of ${maxHeightMm} mm.`,
      });
    else if (heightMm > WARN_HEIGHT_MM)
      issues.push({
        severity: "warning",
        message: `Slip height ${heightMm} mm exceeds ${WARN_HEIGHT_MM} mm. Check the paper length before printing.`,
      });
    const ok = !issues.some((i) => i.severity === "error");
    const png = bitmapToPng(bitmap);
    const escpos = ok ? encode(bitmap) : new Uint8Array(0);
    check();
    return { ok, issues, width, bitmap, heightMm, png, escpos };
  } catch (e) {
    issues.push({
      severity: "error",
      message: e instanceof Error ? e.message : "Render failed",
      ...(e instanceof SourceError ? e.location : { line: 1, column: 1 }),
    });
    const dots = PAPER[width].dots;
    const bitmap = { width: dots, height: 1, data: new Uint8Array(dots / 8) };
    return {
      ok: false,
      issues,
      width,
      bitmap,
      heightMm: 1 / DOTS_PER_MM,
      png: bitmapToPng(bitmap),
      escpos: new Uint8Array(0),
    };
  }
}
