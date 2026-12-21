import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderSlip } from "../../src/index.js";
import { printIssues } from "../../src/cli/format.js";
import { binName, blockReason, downloadable, escposDownload, extraBlockers, pngDownload } from "../src/downloads";

describe("downloads", () => {
  it.each([58, 80] as const)("the .bin is exactly renderSlip().escpos at %i mm", async (width) => {
    const source = readFileSync("examples/showcase/03-gate-change.oui", "utf8");
    const r = await renderSlip(source, { width });
    const d = escposDownload(r, "03-gate-change");
    expect(d.filename).toBe(`03-gate-change-${width}mm.bin`);
    // The nc hint uses binName() with the selected width; it names the same file.
    expect(binName("03-gate-change", width)).toBe(d.filename);
    expect(r.ok).toBe(true);
    expect(d.bytes.length).toBeGreaterThan(0);
    expect(Buffer.from(d.bytes).equals(Buffer.from(r.escpos))).toBe(true);
    // Independent render of the same source gives the same bytes.
    const again = await renderSlip(source, { width });
    expect(Buffer.from(d.bytes).equals(Buffer.from(again.escpos))).toBe(true);
    expect(Buffer.from(pngDownload(r, "x").bytes).equals(Buffer.from(r.png))).toBe(true);
  });
});

describe("downloadable (F1)", () => {
  const idle = { playing: false, pending: false };
  const gate = readFileSync("examples/showcase/03-gate-change.oui", "utf8");

  it("offers a valid slip with non-empty bytes", async () => {
    const r = await renderSlip(gate, { width: 80 });
    expect(r.ok).toBe(true);
    expect(r.escpos.length).toBeGreaterThan(0);
    expect(r.png.length).toBeGreaterThan(0);
    expect(downloadable(r, idle)).toBe(true);
    expect(blockReason(r, idle)).toBeNull();
  });

  it.each([
    ["a parse error", 'root = Card([Heading("x"'],
    ["an empty card", "root = Card([])"],
    ["an unknown component", 'root = Card([Nope("x")])'],
    ["empty source", ""],
  ])("blocks %s, as the CLI does", async (_name, source) => {
    const r = await renderSlip(source, { width: 80 });
    expect(printIssues(r).length).toBeGreaterThan(0);
    expect(downloadable(r, idle)).toBe(false);
    expect(blockReason(r, idle)).not.toBeNull();
  });

  it("blocks while Playback runs and while an edit waits to render", async () => {
    const r = await renderSlip(gate, { width: 58 });
    expect(downloadable(r, { playing: true, pending: false })).toBe(false);
    expect(downloadable(r, { playing: false, pending: true })).toBe(false);
    expect(downloadable(null, idle)).toBe(false);
  });

  it("valid then invalid: the new render turns downloads off", async () => {
    const good = await renderSlip(gate, { width: 80 });
    const bad = await renderSlip(gate.replace("root = Card([", "root = Card(["  + "Nope(1), "), { width: 80 });
    expect(downloadable(good, idle)).toBe(true);
    expect(downloadable(bad, idle)).toBe(false);
  });

  it("shows the blank-slip blocker that is not in result.issues", async () => {
    const r = await renderSlip("root = Card([])", { width: 80 });
    const extra = extraBlockers(r);
    expect([...r.issues, ...extra].some((i) => i.severity === "error")).toBe(true);
  });
});
