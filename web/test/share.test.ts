import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeShare, encodeShare } from "../src/share";

describe("share links", () => {
  const sources = [
    readFileSync("examples/showcase/01-email-triage.oui", "utf8"),
    'root = Card([Heading("Café ☕ — 1 ½ cups")])',
    "",
  ];
  for (const source of sources) {
    it.each([58, 80] as const)(`round-trips ${JSON.stringify(source.slice(0, 20))} at %i mm`, async (width) => {
      const hash = await encodeShare({ source, width });
      expect(hash).toMatch(/^w=(58|80)&[zs]=[A-Za-z0-9_-]*$/);
      expect(await decodeShare("#" + hash)).toEqual({ source, width });
    });
  }
  it("rejects garbage", async () => {
    expect(await decodeShare("#w=80&z=!!!")).toBeNull();
    expect(await decodeShare("#nothing")).toBeNull();
  });
});
