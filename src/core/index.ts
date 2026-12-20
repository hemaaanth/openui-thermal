import {
  createParser,
  evaluateRoot,
  isElementNode,
} from "@openuidev/lang-core";
import { thermalLibrary } from "./library.js";
import {
  PAPER,
  type RenderOptions,
  type RenderResult,
  type SlipIssue,
} from "./types.js";
import { bitmapToPng, encodeEscpos } from "./bytes.js";
import { Paper } from "./paper.js";
export * from "./types.js";
export * from "./library.js";
export * from "./bytes.js";

const parser = createParser(thermalLibrary.toJSONSchema(), "Card");

export async function renderSlip(
  source: string,
  options: RenderOptions = {},
): Promise<RenderResult> {
  const width = options?.width === 58 ? 58 : 80,
    dots = PAPER[width].dots;
  const issues: SlipIssue[] = [];
  const end = performance.now() + (options?.timeoutMs ?? 2000);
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
    if (source.length > 32768) throw Error("Source exceeds 32768 characters");
    check();
    const parsed = parser.parse(source);
    const root = evaluateRoot(parsed, {
      ctx: { getState: () => undefined, resolveRef: () => undefined },
      library: thermalLibrary,
      store: null,
    });
    for (const e of parsed.meta.errors)
      issues.push({
        severity: e.severity ?? "error",
        message: e.message,
        component: e.component,
        line: 1,
        column: 1,
      });
    if (!root && !options.partial) throw Error("Missing root component");
    let y = 8;
    function draw(node: unknown) {
      if (!isElementNode(node)) return;
      if (node.typeName === "Text")
        y = paper.text(node.props.value ?? node.props.variant, 0, y, dots) + 8;
      else if (Array.isArray(node.props.children))
        node.props.children.forEach(draw);
    }
    draw(root);
    return result(y, options);
  } catch (e) {
    issues.push({
      severity: "error",
      message: e instanceof Error ? e.message : "Render failed",
      line: 1,
      column: 1,
    });
    const bitmap = { width: dots, height: 1, data: new Uint8Array(dots / 8) };
    return {
      ok: false,
      issues,
      width,
      bitmap,
      heightMm: 1 / 8,
      png: bitmapToPng(bitmap),
      escpos: encodeEscpos(bitmap),
    };
  }
}
