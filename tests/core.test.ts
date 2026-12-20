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
