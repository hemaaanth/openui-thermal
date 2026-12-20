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
        const r = await renderSlip(source, { width });
        expect(r.issues).toEqual([]);
        expect(r.ok).toBe(true);
        expect(r.bitmap.width).toBe(PAPER[width].dots);
        const golden = readFileSync(
          "docs/slips/" + file.slice(0, -4) + "-" + width + ".png",
        );
        expect(golden.equals(r.png)).toBe(true);
        const { bitmap } = decodeEscpos(r.escpos);
        expect(bitmap).toEqual(r.bitmap);
        expect(r.png[24]).toBe(1);
        const decoded = PNG.sync.read(golden);
        expect(decoded.width).toBe(bitmap.width);
        expect(decoded.height).toBe(bitmap.height);
        const packed = new Uint8Array(bitmap.data.length);
        for (let i = 0; i < decoded.data.length / 4; i++)
          if (decoded.data[i * 4] === 0) packed[i >> 3] |= 128 >> (i % 8);
        expect(packed).toEqual(bitmap.data);
      },
    );
  });
}
