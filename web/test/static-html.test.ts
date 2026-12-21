import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { REPO_URL } from "../src/config";
import { getSystemPrompt } from "../../src/index";
import { guideFor, guideSizeText } from "../src/guide";

// What the page shows before (and without) JavaScript must match what JS sets later.
const html = readFileSync("web/index.html", "utf8");

describe("static page HTML", () => {
  it("the Source link points at the repo without JS", () => {
    expect(html).toContain(`id="repo-link" href="${REPO_URL}" data-repo aria-label="GitHub"`);
  });
  it("the printer body carries no light and no model text", () => {
    expect(html).not.toMatch(/class="led"|printer-name|OT-\d+|TM-\d+|dpi/);
  });
  it("the page has no tabs, no status badge and no save or copy-link buttons", () => {
    expect(html).not.toMatch(/role="tab"|data-tab|Prints clean|id="share"|id="dl-|Runs in your browser/);
    // The status line starts empty. main.ts fills it only for an error.
    expect(html).toMatch(/id="status" role="status"><\/span>/);
  });
  it("each paper width switch has a name without a visible label", () => {
    const groups = html.match(/role="radiogroup" aria-label="Paper width"/g) ?? [];
    expect(groups).toHaveLength(2);
    expect(html).not.toMatch(/>Paper</);
  });
  it("the mark in the page and the favicon are the same shape", () => {
    const shape = /d="(M0 0h9v9H0z[^"]+)"/.exec(html)?.[1];
    expect(shape).toBeTruthy();
    // Top bar, masthead and favicon.
    expect(html.split(shape!).length - 1).toBe(3);
    expect(decodeURIComponent(/rel="icon" href="([^"]+)"/.exec(html)![1])).toContain(`d='${shape}'`);
  });
  it("loads fonts and styles from the page's own origin only", () => {
    const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
    const outside = urls.filter((u) => /^(https?:)?\/\//.test(u) && !u.startsWith(REPO_URL));
    expect(outside).toEqual([]);
    expect(urls.filter((u) => u.endsWith(".woff2"))).toHaveLength(4);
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
