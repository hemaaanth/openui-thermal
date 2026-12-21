import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { REPO_URL } from "../src/config";
import { getSystemPrompt } from "../../src/index";
import { guideFor, guideSizeText } from "../src/guide";

// What the page shows before (and without) JavaScript must match what JS sets later.
const html = readFileSync("web/index.html", "utf8");

describe("static page HTML", () => {
  it("the Source link points at the repo without JS", () => {
    expect(html).toContain(`id="repo-link" href="${REPO_URL}"`);
  });
  it("the printer label in the HTML is the one JS writes (no name flash on load)", () => {
    expect(html).toContain(`id="printer-name">OT-80 · 203 dpi<`);
    expect(html).not.toMatch(/TM-\d+/);
  });
  it.each([58, 80] as const)("the guide size line at %i mm describes the guide that is copied at that width", (width) => {
    expect(guideFor(width)).toBe(getSystemPrompt({ width }));
    const n = guideFor(width).length.toLocaleString("en-US");
    expect(guideSizeText(width)).toContain(`at ${width} mm, ${n} characters.`);
  });
  it("the 58 mm and 80 mm guides differ, so one fixed line cannot describe both", () => {
    expect(guideFor(58)).not.toBe(guideFor(80));
  });
});
