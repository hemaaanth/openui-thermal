import { it, expect } from "vitest";
import {
  renderSlip,
  decodeEscpos,
  getSystemPrompt,
  PAPER,
} from "../src/index.js";
it.each([58, 80] as const)("prints text at %i mm", async (width) => {
  const r = await renderSlip('root = Card([Text("First slip")])', { width });
  expect(r.issues).toEqual([]);
  expect(r.ok).toBe(true);
  expect(r.bitmap.width).toBe(PAPER[width].dots);
  expect(r.bitmap.data.some(Boolean)).toBe(true);
  expect(decodeEscpos(r.escpos)).toEqual({
    bitmap: r.bitmap,
    events: [
      { type: "init" },
      { type: "feed", lines: 7 },
      { type: "cut", mode: "full" },
    ],
  });
  expect(getSystemPrompt({ width })).toContain("Checklist(");
});
it("fits a 24x48 display heading on narrow paper", async () => {
  const a = await renderSlip('root = Heading("1234567890123456")', {
    width: 58,
  });
  const b = await renderSlip('root = Heading("12345678901234567")', {
    width: 58,
  });
  expect(a.bitmap.height).toBe(64);
  expect(b.bitmap.height).toBe(116);
});
it("renders both column and row data with the same table layout", async () => {
  const a = await renderSlip(
    'root = Table([Col("Name",["Tea","Lemon and thyme biscuits"]),Col("Price",[3,12])])',
    { width: 58 },
  );
  const b = await renderSlip(
    'root = Table(["Name","Price"],[["Tea",3],["Lemon and thyme biscuits",12]])',
    { width: 58 },
  );
  expect(a.ok && b.ok).toBe(true);
  expect(a.bitmap).toEqual(b.bitmap);
});
it("keeps the 36-dot pen box clear unless checked", async () => {
  const r = await renderSlip('root=Checklist(["A",{label:"B",checked:true}])');
  const black = (x: number, y: number) =>
    Boolean(r.bitmap.data[y * 72 + (x >> 3)] & (128 >> (x % 8)));
  expect(black(0, 8) && black(35, 43)).toBe(true);
  expect(black(14, 32)).toBe(false);
  expect(black(14, 84)).toBe(true);
});
it("uses the injected grayscale loader for all three dither modes", async () => {
  const loadImage = async (src: string) => {
    expect(src).toBe("fixture:test");
    return { width: 8, height: 4, gray: new Uint8Array(32).fill(96) };
  };
  const rows = [];
  for (const dither of ["floyd-steinberg", "ordered", "threshold"] as const) {
    const r = await renderSlip('root = Image("alt","fixture:test")', {
      loadImage,
      dither,
    });
    expect(r.issues).toEqual([]);
    const data = r.bitmap.data;
    rows.push(
      Array.from(
        { length: 4 },
        (_, i) =>
          ((data[(8 + i) * 72 + 35] << 4) & 255) |
          (data[(8 + i) * 72 + 36] >> 4),
      ),
    );
  }
  expect(rows[2]).toEqual([255, 255, 255, 255]);
  expect(rows[1]).toEqual([85, 187, 85, 238]);
  expect(rows[0]).not.toEqual(rows[1]);
  expect(rows[0]).not.toEqual(rows[2]);
});
