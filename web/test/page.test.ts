import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { editorRows } from "../src/highlight";
import { MAX_SOURCE_LINES } from "../src/limits";

const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, `rule ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf("}", at));
}

describe("editor over the source limit", () => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `l${i} = Text("row ${i}")`).join("\n");

  it("colours every line at the limit", () => {
    const view = editorRows(lines(MAX_SOURCE_LINES));
    expect(view.plain).toBe(false);
    if (!view.plain) expect(view.rows).toHaveLength(MAX_SOURCE_LINES);
  });

  it("keeps the whole text, plain, one line over the limit", () => {
    const source = `${lines(MAX_SOURCE_LINES)}\n`;
    const view = editorRows(source);
    expect(view).toEqual({ plain: true, text: source });
  });

  it("keeps the whole text over the character limit", () => {
    const source = "x".repeat(40_000);
    expect(editorRows(source)).toEqual({ plain: true, text: source });
  });
});

describe("long unbroken messages", () => {
  it("wrap inside the toast and the issue list", () => {
    expect(rule(".toast")).toContain("overflow-wrap: anywhere");
    expect(rule(".issue .msg")).toContain("overflow-wrap: anywhere");
  });
});

describe("the printer does not scroll", () => {
  it("only the chute scrolls", () => {
    expect(rule(".stage")).toContain("overflow: hidden");
    expect(rule(".scene")).toContain("overflow: hidden");
    expect(rule(".chute")).toContain("overflow-y: auto");
  });
});
