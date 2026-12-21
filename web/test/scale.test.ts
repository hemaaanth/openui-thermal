import { describe, expect, it } from "vitest";
import { DOTS, MARGIN_DOTS, paperCss, pickScale, printPlan } from "../src/paper";
import { DOTS_PER_STEP, MAX_PRINT_MS, STEP_MS } from "../src/config";

describe("pickScale", () => {
  const widths = [58, 80] as const;
  const rooms: [number, number][] = [
    [390, 3], [390, 2], [375, 3], [360, 4], [768, 2], [716, 1], [716, 2], [716, 1.25], [716, 1.5], [1440, 1], [1440, 2],
  ];
  it.each(rooms)("stage %i px at DPR %s: whole device px per dot, and the paper fits the stage", (room, dpr) => {
    for (const width of widths) {
      const s = pickScale(room, dpr, width);
      if (s.exact) expect(Number.isInteger(s.device)).toBe(true);
      expect(s.device).toBeGreaterThanOrEqual(1);
      // The strip is never wider than the stage: nothing pans, nothing is cut.
      expect(paperCss(width, s, room)).toBeLessThanOrEqual(room);
    }
  });

  it("a desktop stage shows one CSS px per dot at both widths", () => {
    for (const width of widths) {
      expect(pickScale(700, 1, width)).toEqual({ css: 1, device: 1, exact: true });
      expect(pickScale(700, 2, width)).toEqual({ css: 1, device: 2, exact: true });
    }
  });

  it("a 390 px phone at DPR 3 shows 58 mm whole, at 2 device px per dot", () => {
    expect(pickScale(390, 3, 58)).toEqual({ css: 2 / 3, device: 2, exact: true });
    expect(paperCss(58, pickScale(390, 3, 58), 390)).toBeLessThanOrEqual(390 - 24);
  });

  it("a 390 px phone at DPR 3 shows 80 mm edge to edge, still on whole device px", () => {
    const s = pickScale(390, 3, 80);
    expect(s).toEqual({ css: 2 / 3, device: 2, exact: true });
    expect(DOTS[80] * s.css).toBeLessThanOrEqual(390);
  });

  it("390x844 at DPR 1: 58 mm is exact; 80 mm cannot be, so it is fitted smooth", () => {
    expect(pickScale(390, 1, 58)).toEqual({ css: 1, device: 1, exact: true });
    const s = pickScale(390, 1, 80);
    expect(s.exact).toBe(false);
    expect(s.css).toBeGreaterThan(0.6);
    expect(DOTS[80] * s.css).toBeLessThanOrEqual(390);
  });

  it("paper width covers the printable dots plus both margins when there is room", () => {
    const s = pickScale(900, 1, 80);
    expect(paperCss(80, s)).toBe(DOTS[80] + 2 * MARGIN_DOTS[80]);
  });
});

describe("printPlan: the feed cadence", () => {
  it("feeds a short slip in fixed steps at the head's line rate", () => {
    const p = printPlan(960);
    expect(p.stepDots).toBe(DOTS_PER_STEP);
    expect(p.steps).toBe(Math.ceil(960 / DOTS_PER_STEP));
    expect(p.ms).toBeCloseTo(p.steps * STEP_MS, 5);
    expect(p.ms).toBeLessThan(MAX_PRINT_MS);
  });

  it("never runs longer than the cap, however long the slip", () => {
    for (const dots of [1200, 2400, 4800]) {
      const p = printPlan(dots);
      expect(p.ms).toBeLessThanOrEqual(MAX_PRINT_MS + 0.001);
      expect(p.steps * p.stepDots).toBeGreaterThanOrEqual(dots);
      expect(p.stepDots).toBeGreaterThanOrEqual(DOTS_PER_STEP);
    }
  });

  it("the shortest slip is one step", () => {
    expect(printPlan(1)).toEqual({ stepDots: DOTS_PER_STEP, steps: 1, ms: STEP_MS });
  });
});
