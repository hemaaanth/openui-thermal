import { readProgram, SourceError } from "./program.js";
import {
  PAPER,
  type RenderOptions,
  type RenderResult,
  type SlipIssue,
} from "./types.js";
import { bitmapToPng, encodeEscpos } from "./bytes.js";
import { Layout } from "./layout.js";
import { Paper } from "./paper.js";
export * from "./types.js";
export * from "./library.js";
export * from "./bytes.js";

export async function renderSlip(
  source: string,
  options: RenderOptions = {},
): Promise<RenderResult> {
  const width = options?.width === 58 ? 58 : 80,
    dots = PAPER[width].dots;
  const issues: SlipIssue[] = [];
  const timeout = options?.timeoutMs ?? 2000;
  const end = performance.now() + (Number.isFinite(timeout) ? timeout : 2000);
  const check = () => {
    if (performance.now() >= end) throw Error("Render timed out");
  };
  const paper = new Paper(dots, check);
  function result(height: number, opts: RenderOptions): RenderResult {
    const bitmap = paper.finish(height);
    return {
      ok: !issues.some((i) => i.severity === "error"),
      issues,
      width,
      bitmap,
      heightMm: height / 8,
      png: bitmapToPng(bitmap),
      escpos: encodeEscpos(bitmap, opts),
    };
  }
  try {
    check();
    const root = readProgram(source, !!options.partial, issues, check);
    const layout = new Layout(paper, options, issues, end);
    const y = await layout.draw(root, 0, 8, dots);
    const output = result(y + 8, options);
    check();
    return output;
  } catch (e) {
    issues.push({
      severity: "error",
      message: e instanceof Error ? e.message : "Render failed",
      ...(e instanceof SourceError ? e.location : { line: 1, column: 1 }),
    });
    const bitmap = { width: dots, height: 1, data: new Uint8Array(dots / 8) };
    return {
      ok: false,
      issues,
      width,
      bitmap,
      heightMm: 1 / 8,
      png: bitmapToPng(bitmap),
      escpos: encodeEscpos(bitmap, {
        cut: options?.cut ?? "full",
        feedLines:
          Number.isInteger(options?.feedLines) &&
          options.feedLines! >= 0 &&
          options.feedLines! <= 255
            ? options.feedLines
            : 7,
      }),
    };
  }
}
