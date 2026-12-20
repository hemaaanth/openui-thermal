import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PAPER, renderSlip } from "../../src/index.js";

const dir = "examples/showcase/";
const files = readdirSync(dir).filter((f) => f.endsWith(".oui")).sort();

describe("showcase slips", () => {
  it("has three hero slips and at least four more", () => {
    expect(files.length).toBeGreaterThanOrEqual(7);
  });

  for (const file of files) {
    it.each([58, 80] as const)(`${file} renders clean at %i mm`, async (width) => {
      const r = await renderSlip(readFileSync(dir + file, "utf8"), { width });
      expect(r.issues).toEqual([]);
      expect(r.ok).toBe(true);
      expect(r.bitmap.width).toBe(PAPER[width].dots);
      if (width === 80) expect(r.heightMm).toBeLessThan(200);
    });
  }
});
