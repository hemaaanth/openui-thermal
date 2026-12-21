import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderSlip } from "../../src/index.js";
import { editorRows } from "../src/highlight";
import { MAX_SOURCE_LINES } from "../src/limits";
import { bitmapToImageData, rig } from "../src/paper";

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

describe("the paper on the page", () => {
  // Node has no canvas. This is the part of ImageData the page's paint code uses.
  class Pixels {
    data: Uint8ClampedArray;
    constructor(
      public width: number,
      public height: number,
    ) {
      this.data = new Uint8ClampedArray(width * height * 4);
    }
  }
  (globalThis as { ImageData?: unknown }).ImageData ??= Pixels;

  const showcase = "examples/showcase";
  const slips = readdirSync(showcase).filter((f) => f.endsWith(".oui"));

  it.each([58, 80] as const)("is the Node render, dot for dot, at %i mm", async (width) => {
    expect(slips.length).toBeGreaterThan(0);
    for (const file of slips) {
      const r = await renderSlip(readFileSync(`${showcase}/${file}`, "utf8"), { width });
      const b = r.bitmap;
      const rowBytes = Math.ceil(b.width / 8);
      expect(b.data.length, file).toBe(rowBytes * b.height);
      const img = bitmapToImageData(b);
      expect([img.width, img.height], file).toEqual([b.width, b.height]);
      let wrong = 0;
      for (let y = 0; y < b.height; y++) {
        for (let x = 0; x < b.width; x++) {
          const ink = (b.data[y * rowBytes + (x >> 3)] & (0x80 >> (x & 7))) !== 0;
          if (ink !== (img.data[(y * b.width + x) * 4 + 3] === 255)) wrong++;
        }
      }
      expect(wrong, file).toBe(0);
    }
  });
});

describe("the page structure", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");

  it("has the slips, then the agent setup, then the stage, then the program", () => {
    const at = ["panel-slips", "panel-agent", 'id="stage"', "panel-code"].map((id) => html.indexOf(id));
    expect(at.every((n) => n > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("keeps both side columns the same width, with the agent setup under the slip list", () => {
    const desk = css.slice(css.indexOf("@media (min-width: 1180px)"), css.indexOf("@media (max-width: 1179.98px)"));
    expect(desk).toContain("grid-template-columns: var(--side) minmax(0, 1fr) var(--side);");
    expect(desk).toMatch(/\.panel-slips \{\s+grid-column: 1;\s+grid-row: 1;/);
    expect(desk).toMatch(/\.panel-agent \{\s+grid-column: 1;\s+grid-row: 2;/);
    expect(desk).toMatch(/\.panel-code \{\s+grid-column: 3;/);
  });

  it("ships every font it names, with a licence, and names no outside host", () => {
    const files = [...css.matchAll(/url\("\.\/fonts\/([^"]+)"\)/g)].map((m) => m[1]);
    expect(files).toHaveLength(4);
    for (const f of files) expect(existsSync(new URL(`../src/fonts/${f}`, import.meta.url)), f).toBe(true);
    for (const f of ["Departure-Mono", "IBM-Plex-Sans", "IBM-Plex-Mono"]) {
      expect(readFileSync(new URL(`../src/fonts/LICENSE-${f}.txt`, import.meta.url), "utf8")).toContain("SIL OPEN FONT LICENSE");
    }
    expect(css).not.toMatch(/url\(\s*["']?(https?:)?\/\//);
    expect(css.match(/font-display: swap/g)).toHaveLength(4);
  });

  it("the Print key has a fixed width, so a font cannot resize anything on the printer", () => {
    expect(rule(".key")).toMatch(/\n  width: \d+px;/);
  });

  it("keeps wrapped rows out of the line-number gutter, in both editor layers", () => {
    expect(css).toMatch(/\.lines > div \{\n  position: relative;\n  padding: 0 12px 0 40px;/);
    expect(css).toMatch(/#source \{[^}]*\n  left: 40px;[^}]*\n  padding: 0 12px 0 0;/);
    expect(css).not.toContain("text-indent: 2ch");
  });

  it("places the printer in the first paint exactly where main.ts keeps it", () => {
    const script = /<script>\n([\s\S]*?)\/\* apply \*\//.exec(html)![1];
    const firstRig = new Function(`${script}; return firstRig;`)() as (room: number, dpr: number, w: number) => Record<string, number>;
    let n = 0;
    for (const dpr of [1, 1.25, 1.5, 1.75, 2, 2.5, 2.625, 3, 3.5, 4]) {
      for (let room = 280; room <= 1400; room += 1) {
        for (const w of [58, 80] as const) {
          const { scale: _, ...want } = rig(room, dpr, w);
          expect(firstRig(room, dpr, w), `${room}px at DPR ${dpr}, ${w} mm`).toEqual(want);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(20000);
    // The script comes before the printer in the document, so no paint can show the printer without it.
    expect(html.indexOf("/* apply */")).toBeLessThan(html.indexOf('class="printer"'));
  });

  it("Print does nothing while a share link is refused", () => {
    expect(main).toMatch(/async function print\(\) \{\n  \/\/[^\n]*\n  if \(state\.refused\) return;/);
    expect(main).toMatch(/refuse\(message\);\n  state\.refused = true;/);
    expect(main).toContain("if (!andPrint || state.refused) {");
  });

  it("keeps the phone Print button and the top bar the same size whatever font is loaded", () => {
    expect(css).toMatch(/grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) 90px;/);
    expect(css).toMatch(/\.dock-print \{[^}]*\n    width: 82px;/);
    expect(css).toMatch(/\.topbar \{[^}]*\n    height: calc\(49px \+ env\(safe-area-inset-top, 0px\)\);/);
  });

  it("gives every agent snippet one height, so the box does not resize on a switch", () => {
    expect(css).toMatch(/\.snippet\.tall pre \{\n  flex: none;\n  height: 62px;/);
  });

  it("says nothing about a program that prints", () => {
    expect(main).not.toContain("Prints clean");
    expect(main).toMatch(/statusEl\.textContent = errors \? .* : "";/);
  });

  it("still reads share links from the address", () => {
    expect(main).toContain("readLink(");
    expect(main).toContain("rejectLink(");
  });
});
