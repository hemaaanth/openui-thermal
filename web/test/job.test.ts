import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderSlip } from "../../src/index.js";
import { PrintJob } from "../src/job";
import { sourceTooLarge } from "../src/limits";

// Drives the same PrintJob object main.ts uses, through the page's transitions.
const desk = 'root = Card([Heading("Desk test")])';
const gate = readFileSync("examples/showcase/03-gate-change.oui", "utf8");

async function printed(job: PrintJob, source: string) {
  job.setSource(source);
  job.rendered(source, job.width, await renderSlip(source, { width: job.width }));
}

describe("PrintJob page transitions (downloads)", () => {
  it("good render, then a rejected share link: no downloads (review blocker)", async () => {
    const job = new PrintJob();
    job.setWidth(58);
    await printed(job, desk);
    expect(job.download()?.escpos.length).toBeGreaterThan(0);
    // hashchange to a 601-line link: readHash clears the editor and calls tooLarge().
    job.setWidth(80);
    job.reject("");
    expect(job.download()).toBeNull();
    expect(job.current).toBeNull();
    expect(job.reason()).toBe("none");
  });

  it("an edit timer that fires after a refused link, slip or second edit does nothing (repair 1 item 2)", async () => {
    // main.ts runs the debounced render only when job.editWaiting(ticket) is true.
    const job = new PrintJob();
    const t1 = job.edit("root = Card([Heading(\"Desk\")])");
    expect(job.editWaiting(t1)).toBe(true);
    job.reject(""); // rejectLink()
    expect(job.editWaiting(t1)).toBe(false);

    const t2 = job.edit(desk);
    job.setSource(gate); // loadSlip() or a share link
    expect(job.editWaiting(t2)).toBe(false);

    const t3 = job.edit(desk);
    const t4 = job.edit(desk + " ");
    expect(job.editWaiting(t3)).toBe(false);
    expect(job.editWaiting(t4)).toBe(true);
    job.startPlay(desk); // Playback
    expect(job.editWaiting(t4)).toBe(false);
  });

  it("an older render never matches a newer source", async () => {
    const job = new PrintJob();
    await printed(job, desk);
    const old = await renderSlip(desk, { width: 80 });
    // Gallery or share link loads new source; the old render arrives late.
    job.setSource(gate);
    job.rendered(desk, 80, old);
    expect(job.download()).toBeNull();
    expect(job.reason()).toBe("none, rendering…");
    job.rendered(gate, 80, await renderSlip(gate, { width: 80 }));
    expect(job.download()).not.toBeNull();
  });

  it("width change blocks until the new width renders", async () => {
    const job = new PrintJob();
    await printed(job, desk);
    job.setWidth(58);
    expect(job.download()).toBeNull();
    job.rendered(desk, 58, await renderSlip(desk, { width: 58 }));
    expect(job.download()?.width).toBe(58);
  });

  it("edit: off while pending, off for an older render, on for its own render", async () => {
    const job = new PrintJob();
    await printed(job, desk);
    job.edit(gate);
    expect(job.download()).toBeNull();
    job.rendered(desk, 80, await renderSlip(desk, { width: 80 }));
    expect(job.pending).toBe(true);
    expect(job.download()).toBeNull();
    job.rendered(gate, 80, await renderSlip(gate, { width: 80 }));
    expect(job.pending).toBe(false);
    expect(job.download()).not.toBeNull();
  });

  it("edit to invalid source: off; back to valid: on", async () => {
    const job = new PrintJob();
    await printed(job, desk);
    const bad = 'root = Card([Heading("x")';
    job.edit(bad);
    job.rendered(bad, 80, await renderSlip(bad, { width: 80 }));
    expect(job.download()).toBeNull();
    job.edit(desk);
    job.rendered(desk, 80, await renderSlip(desk, { width: 80 }));
    expect(job.download()).not.toBeNull();
  });

  it("Playback: source is the full program, partial renders never unlock, the full render does after stop", async () => {
    const job = new PrintJob();
    job.edit(gate); // Playback started inside the edit debounce
    job.startPlay(gate);
    expect(job.source).toBe(gate); // the share link encodes this, not the typed prefix
    const prefix = gate.slice(0, 40);
    job.rendered(prefix, 80, await renderSlip(prefix, { width: 80, partial: true }));
    expect(job.download()).toBeNull();
    job.rendered(gate, 80, await renderSlip(gate, { width: 80 }));
    expect(job.download()).toBeNull(); // still playing
    job.stopPlay();
    expect(job.download()).not.toBeNull();
  });

  it("Playback stopped early: the partial render is not offered", async () => {
    const job = new PrintJob();
    job.startPlay(gate);
    const prefix = gate.slice(0, 120);
    job.rendered(prefix, 80, await renderSlip(prefix, { width: 80, partial: true }));
    job.stopPlay();
    expect(job.download()).toBeNull();
  });

  it("CR and CRLF sources match their LF render", async () => {
    const job = new PrintJob();
    const lf = gate.replace(/\r\n?/g, "\n");
    job.setSource(lf.replace(/\n/g, "\r"));
    job.rendered(lf.replace(/\n/g, "\r\n"), 80, await renderSlip(lf, { width: 80 }));
    expect(job.source).toBe(lf);
    expect(job.download()).not.toBeNull();
  });
});

describe("line endings (review item 3)", () => {
  it.each([
    ["LF", "\n"],
    ["CR", "\r"],
    ["CRLF", "\r\n"],
  ])("601 %s lines are over the limit", (_name, nl) => {
    expect(sourceTooLarge("x" + nl.repeat(600))).toMatch(/600 lines/);
    expect(sourceTooLarge("x" + nl.repeat(599))).toBeNull();
  });
});
