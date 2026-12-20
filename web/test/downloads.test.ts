import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderSlip } from "../../src/index.js";
import { escposDownload, pngDownload } from "../src/downloads";

describe("downloads", () => {
  it.each([58, 80] as const)("the .bin is exactly renderSlip().escpos at %i mm", async (width) => {
    const source = readFileSync("examples/showcase/03-gate-change.oui", "utf8");
    const r = await renderSlip(source, { width });
    const d = escposDownload(r, "03-gate-change");
    expect(d.filename).toBe(`03-gate-change-${width}mm.bin`);
    expect(Buffer.from(d.bytes).equals(Buffer.from(r.escpos))).toBe(true);
    // Independent render of the same source gives the same bytes.
    const again = await renderSlip(source, { width });
    expect(Buffer.from(d.bytes).equals(Buffer.from(again.escpos))).toBe(true);
    expect(Buffer.from(pngDownload(r, "x").bytes).equals(Buffer.from(r.png))).toBe(true);
  });
});
