import jsQR from "jsqr";
import { loadImage } from "../examples/basic/image-loader.js";
import { readFileSync, readdirSync } from "node:fs";
import { PNG } from "pngjs";
import { describe, it, expect } from "vitest";
import { renderSlip, decodeEscpos, PAPER } from "../src/index.js";

for (const file of readdirSync("examples/basic").filter((f) =>
  f.endsWith(".oui"),
)) {
  describe(file, () => {
    it.each([58, 80] as const)(
      "matches the golden PNG and printer pixels at %i mm",
      async (width) => {
        const source = readFileSync("examples/basic/" + file, "utf8");
        const r = await renderSlip(source, { width, loadImage });
        expect(r.issues).toEqual([]);
        expect(r.ok).toBe(true);
        expect(r.bitmap.width).toBe(PAPER[width].dots);
        const golden = readFileSync(
          "docs/slips/" + file.slice(0, -4) + "-" + width + ".png",
        );
        expect(golden.equals(r.png)).toBe(true);
        const { bitmap } = decodeEscpos(r.escpos);
        expect(bitmap.width).toBe(r.bitmap.width);
        expect(bitmap.height).toBe(r.bitmap.height);
        expect(Buffer.from(bitmap.data).equals(r.bitmap.data)).toBe(true);
        expect(r.png[24]).toBe(1);
        const decoded = PNG.sync.read(golden);
        expect(decoded.width).toBe(bitmap.width);
        expect(decoded.height).toBe(bitmap.height);
        const packed = new Uint8Array(bitmap.data.length);
        for (let i = 0; i < decoded.data.length / 4; i++)
          if (decoded.data[i * 4] === 0) packed[i >> 3] |= 128 >> (i % 8);
        expect(Buffer.from(packed).equals(bitmap.data)).toBe(true);
      },
    );
  });
}

it.each([58, 80])("scans the %i mm alert PNG", (width) => {
  const png = PNG.sync.read(readFileSync("docs/slips/alert-" + width + ".png"));
  const result = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  expect(result?.data).toBe("https://example.org/checkout");
});
