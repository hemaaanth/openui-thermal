import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PAPER, renderSlip } from "../../src/index.js";
import { printIssues } from "../../src/cli/format.js";

const dir = "examples/showcase/";
const files = readdirSync(dir).filter((f) => f.endsWith(".oui")).sort();

describe("showcase slips", () => {
  it("is exactly the nineteen desk and home slips", () => {
    expect(files).toEqual([
      "01-email-triage.oui",
      "02-morning-checklist.oui",
      "03-top-three.oui",
      "04-incident.oui",
      "05-package.oui",
      "06-meeting-prep.oui",
      "07-guest-wifi.oui",
      "08-pr-review.oui",
      "09-errands.oui",
      "10-recipe-card.oui",
      "11-focus-block.oui",
      "12-standup.oui",
      "13-grocery-list.oui",
      "14-poem.oui",
      "15-affirmation.oui",
      "16-habit-tracker.oui",
      "17-weather-commute.oui",
      "18-gym-card.oui",
      "19-monthly-spend.oui",
    ]);
    expect(files).not.toContain("03-gate-change.oui");
  });

  for (const file of files) {
    it.each([58, 80] as const)(`${file} renders clean at %i mm`, async (width) => {
      const r = await renderSlip(readFileSync(dir + file, "utf8"), { width });
      expect(r.issues).toEqual([]);
      expect(r.ok).toBe(true);
      expect(r.bitmap.width).toBe(PAPER[width].dots);
      expect(r.escpos.length).toBeGreaterThan(0);
      expect(printIssues(r)).toEqual([]);
      if (width === 80) expect(r.heightMm).toBeLessThan(200);
      // The committed PNG in docs/slips/showcase is this exact render.
      const committed = readFileSync(`docs/slips/showcase/${file.replace(/\.oui$/, "")}-${width}.png`);
      expect(Buffer.from(r.png).equals(committed)).toBe(true);
    });
  }
});
