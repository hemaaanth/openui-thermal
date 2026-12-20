import { readFileSync } from "node:fs";
import { isElementNode } from "@openuidev/lang-core";
import { expect, it } from "vitest";
import { small } from "../src/core/fonts.js";
import { readProgram } from "../src/core/program.js";
import { bitmapToPng, decodeEscpos, renderSlip } from "../src/index.js";

function ink(ch: string, x: number, y: number) {
  if (x < 0 || y < 0 || x >= small.width || y >= small.height) return false;
  const row = small.chars.indexOf(ch) * small.height + y;
  const byte = small.bits.charCodeAt(
    row * Math.ceil(small.width / 8) + (x >> 3),
  );
  return Boolean(byte & (128 >> (x % 8)));
}

it("keeps every small ink dot in a solid 2×2 block inside its own cell", () => {
  for (const ch of small.chars) {
    let count = 0;
    for (let y = 0; y < small.height; y++) {
      for (let x = 0; x < small.width; x++) {
        if (!ink(ch, x, y)) continue;
        count++;
        const solid = [-1, 1].some(
          (dx) =>
            ink(ch, x + dx, y) &&
            [-1, 1].some((dy) => ink(ch, x, y + dy) && ink(ch, x + dx, y + dy)),
        );
        if (!solid || x === 0)
          throw Error(`Thin stroke or missing gutter in ${ch} at (${x}, ${y})`);
      }
    }
    expect(count > 0, ch).toBe(ch.trim() !== "");
  }
});

it("keeps two-dot openings in dense small letters, digits and symbols", () => {
  // Top left of each 2×2 white space between black stems.
  const gaps: Record<string, number[][]> = {
    a: [[4, 13]],
    e: [[4, 9]],
    g: [[4, 11]],
    m: [
      [3, 11],
      [7, 11],
    ],
    w: [
      [3, 11],
      [7, 11],
    ],
    B: [
      [4, 6],
      [4, 12],
    ],
    "8": [
      [4, 6],
      [4, 12],
    ],
    "@": [
      [3, 9],
      [7, 9],
    ],
    "%": [
      [3, 5],
      [7, 14],
    ],
  };
  for (const [ch, points] of Object.entries(gaps)) {
    for (const [x, y] of points) {
      for (const row of [y, y + 1]) {
        const dots = Array.from({ length: small.width }, (_, i) =>
          ink(ch, i, row),
        );
        expect(dots.slice(0, x), ch).toContain(true);
        expect(dots.slice(x, x + 2), ch).toEqual([false, false]);
        expect(dots.slice(x + 2), ch).toContain(true);
      }
    }
  }
});

it("keeps printable ASCII distinct and preserves the Cyrillic hard sign", () => {
  const stride = small.height * Math.ceil(small.width / 8);
  const shape = (ch: string) => {
    const start = small.chars.indexOf(ch) * stride;
    return small.bits.slice(start, start + stride);
  };
  const ascii = Array.from({ length: 95 }, (_, i) =>
    String.fromCharCode(i + 32),
  );
  expect(new Set(ascii.map(shape)).size).toBe(ascii.length);
  expect(shape("Ъ")).not.toBe(shape("Ь"));
});

it("prints the full label specimen and matches both 1:1 crops", async () => {
  const source = readFileSync("examples/label-specimen.oui", "utf8");
  const children = readProgram(source, false, [], () => {})?.props.children;
  if (!Array.isArray(children)) throw Error("Missing specimen rows");
  const rows = children
    .filter(isElementNode)
    .filter((node) => node.typeName === "Text" && node.props.value === "muted");
  expect(rows.map((node) => node.props.variant).join("")).toContain(
    small.chars,
  );
  const r = await renderSlip(source, { width: 80 });
  expect(r.issues).toEqual([]);
  expect(r.ok).toBe(true);
  const { bitmap } = decodeEscpos(r.escpos);
  expect(bitmap).toEqual(r.bitmap);
  const golden = (name: string) => readFileSync(`docs/slips/${name}.png`);
  expect(golden("label-specimen-80").equals(r.png)).toBe(true);
  const stride = bitmap.width / 8;
  for (const [name, top] of [
    ["labels-after", 0],
    ["label-context-80", 120],
  ] as const) {
    const png = golden(name);
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    const data = bitmap.data
      .slice(top * stride, (top + height) * stride)
      .filter((_, i) => i % stride < width / 8);
    expect(png.equals(bitmapToPng({ width, height, data }))).toBe(true);
  }
});

it("switches to records when three small characters no longer fit per column", async () => {
  // Nine columns leave 288 dots after gaps. Three glyphs each need 297.
  const table = await renderSlip(
    'root = Table(["One","Two","Tri","For","Fiv","Six","Sev","Eig","Nin"],[[1,2,3,4,5,6,7,8,9]])',
    { width: 58 },
  );
  expect(table.issues).toEqual([]);
  expect(table.bitmap.height).toBe(16 + 9 * (24 + 4));
});
