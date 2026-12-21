import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BROKEN_LINK, decodeShare, encodeShare } from "../src/share";
import { MAX_SOURCE_CHARS, MAX_SOURCE_LINES, lineCount, sourceTooLarge } from "../src/limits";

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
  it("bounds decompression: a tiny link that inflates past the limit loads nothing (F2)", async () => {
    // 40,000 newlines compress to a few dozen bytes.
    const bomb = await encodeShare({ source: "\n".repeat(40000), width: 80 });
    expect(bomb.length).toBeLessThan(400);
    const out = await decodeShare("#" + bomb);
    expect(out).not.toBeNull();
    expect(out && "rejected" in out).toBe(true);
    // Far past the byte cap: decompression stops early instead of inflating it all.
    const huge = await encodeShare({ source: "a".repeat(5_000_000), width: 58 });
    const t = performance.now();
    const big = await decodeShare("#" + huge);
    expect(big && "rejected" in big).toBe(true);
    expect(performance.now() - t).toBeLessThan(2000);
  });

  it("source and line limits (F2)", () => {
    expect(sourceTooLarge("root = Card([])")).toBeNull();
    expect(sourceTooLarge("x".repeat(MAX_SOURCE_CHARS + 1))).not.toBeNull();
    expect(sourceTooLarge("\n".repeat(MAX_SOURCE_LINES))).not.toBeNull();
    expect(sourceTooLarge("\n".repeat(MAX_SOURCE_LINES - 1))).toBeNull();
    expect(lineCount("a\nb\nc")).toBe(3);
  });

  it("a CR-only link over 600 lines is rejected; a short CR link loads as LF (review item 3)", async () => {
    const big = await decodeShare(`#${await encodeShare({ source: "x" + "\r".repeat(600), width: 80 })}`);
    expect(big && "rejected" in big).toBe(true);
    const ok = await decodeShare(`#${await encodeShare({ source: "a\rb\r\nc", width: 58 })}`);
    expect(ok).toEqual({ source: "a\nb\nc", width: 58 });
  });

  it("a malformed z= or s= link is rejected with a message, not ignored", async () => {
    expect(await decodeShare("#w=80&z=!!!")).toEqual({ rejected: BROKEN_LINK, width: 80 });
    expect(await decodeShare("#w=58&s=!!!")).toEqual({ rejected: BROKEN_LINK, width: 58 });
    // Valid base64url, but not deflate data.
    expect(await decodeShare("#w=58&z=AAAA")).toEqual({ rejected: BROKEN_LINK, width: 58 });
    // A good link cut short in transit.
    const good = await encodeShare({ source: readFileSync("examples/showcase/01-email-triage.oui", "utf8"), width: 80 });
    expect(await decodeShare("#" + good.slice(0, good.length >> 1))).toEqual({ rejected: BROKEN_LINK, width: 80 });
  });

  it("a hash with no z= or s= is not a share link", async () => {
    expect(await decodeShare("#nothing")).toBeNull();
    expect(await decodeShare("#w=80")).toBeNull();
    expect(await decodeShare("")).toBeNull();
  });
});
