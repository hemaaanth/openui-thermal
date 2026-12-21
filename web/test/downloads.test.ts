import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderSlip } from "../../src/index.js";
import { printIssues } from "../../src/cli/format.js";
import { blockReason, downloadable, extraBlockers } from "../src/downloads";

describe("downloadable (F1)", () => {
  const idle = { playing: false, pending: false };
  const gate = readFileSync("examples/showcase/04-incident.oui", "utf8");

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
