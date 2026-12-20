import { describe, expect, it } from "vitest";
import { pickScale } from "../src/paper";

describe("pickScale", () => {
  const cases: [number, number][] = [
    [390, 3], [390, 2], [390, 1], [375, 3], [360, 4], [768, 2], [716, 1], [716, 2], [716, 1.25], [716, 1.5], [1440, 1], [1440, 2],
  ];
  it.each(cases)("stage %i px at DPR %s: whole device px per dot, never below 1 CSS px on integer DPR", (w, dpr) => {
    const s = pickScale(w, dpr);
    expect(s.exact).toBe(true);
    expect(Number.isInteger(s.device)).toBe(true);
    expect(s.device).toBeGreaterThanOrEqual(1);
    if (Number.isInteger(dpr)) {
      expect(Number.isInteger(s.css)).toBe(true);
      expect(s.css).toBeGreaterThanOrEqual(1);
    }
  });
  it("a 390 px phone gets 1 CSS px per dot (the 80 mm paper pans, it does not shrink)", () => {
    expect(pickScale(390, 3)).toEqual({ css: 1, device: 3, exact: true });
  });
  it("390x844 at DPR 1 gets 1 whole device px per dot (F7)", () => {
    expect(pickScale(390, 1)).toEqual({ css: 1, device: 1, exact: true });
  });
});
