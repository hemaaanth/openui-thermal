import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BROKEN_LINK, decodeShare, encodeShare, readLink, unknownSlipMessage } from "../src/share";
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

  // Bytes of `root = Card([Text("\xFF")])`: 0xFF is never valid UTF-8.
  const badUtf8 = new Uint8Array([...new TextEncoder().encode('root = Card([Text("'), 0xff, ...new TextEncoder().encode('")])')]);
  const b64url = (b: Uint8Array) => Buffer.from(b).toString("base64url");

  it("invalid UTF-8 in s= is refused as broken, not printed as U+FFFD (repair 1 item 3)", async () => {
    expect(b64url(badUtf8)).toBe("cm9vdCA9IENhcmQoW1RleHQoIv8iKV0p");
    expect(await decodeShare("#s=cm9vdCA9IENhcmQoW1RleHQoIv8iKV0p")).toEqual({ rejected: BROKEN_LINK, width: 80 });
    expect(await decodeShare("#w=58&s=cm9vdCA9IENhcmQoW1RleHQoIv8iKV0p")).toEqual({ rejected: BROKEN_LINK, width: 58 });
  });

  it("invalid UTF-8 in z= is refused as broken (repair 1 item 3)", async () => {
    const packed = new Uint8Array(
      await new Response(new Blob([badUtf8]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer(),
    );
    expect(await decodeShare(`#w=58&z=${b64url(packed)}`)).toEqual({ rejected: BROKEN_LINK, width: 58 });
  });
});

describe("readLink: what a URL hash loads", () => {
  const ids = ["01-email-triage", "04-incident"];

  it("a present but empty slip= is refused, like any slip that does not exist (repair 1 blocker)", async () => {
    expect(await readLink("#w=80&slip=", ids, 58)).toEqual({ rejected: "Share link names no slip. Pick a slip.", width: 80 });
    expect(await readLink("#slip=", ids, 58)).toEqual({ rejected: "Share link names no slip. Pick a slip.", width: 58 });
    expect(await readLink("#slip=%20&w=58", ids, 80)).toEqual({ rejected: "Share link names no slip. Pick a slip.", width: 58 });
  });

  it("an unknown slip is refused with its name, cut to 40 characters", async () => {
    expect(await readLink("#slip=nope&w=58", ids, 80)).toEqual({
      rejected: "Share link names a slip that does not exist: nope. Pick a slip.",
      width: 58,
    });
    const long = await readLink(`#slip=${"W".repeat(60)}`, ids, 80);
    expect(long).toEqual({ rejected: unknownSlipMessage("W".repeat(40)), width: 80 });
  });

  it("a known slip loads at the link's width, or the screen default when it has none", async () => {
    expect(await readLink("#slip=04-incident&w=58", ids, 80)).toEqual({ slip: "04-incident", width: 58 });
    expect(await readLink("#slip=04-incident", ids, 58)).toEqual({ slip: "04-incident", width: 58 });
  });

  it("an old link to a slip that was removed is refused, against the real slip list", async () => {
    const real = readdirSync("examples/showcase")
      .filter((f) => f.endsWith(".oui"))
      .map((f) => f.slice(0, -4));
    expect(real).toHaveLength(19);
    expect(real).not.toContain("03-gate-change");
    for (const gone of ["03-gate-change", "06-daily-metrics", "08-packing-list"]) {
      expect(await readLink(`#w=58&slip=${gone}`, real, 80)).toEqual({ rejected: unknownSlipMessage(gone), width: 58 });
      expect(await readLink(`#slip=${gone}`, real, 80)).toEqual({ rejected: unknownSlipMessage(gone), width: 80 });
    }
    // Every slip that exists still loads by id.
    for (const id of real) expect(await readLink(`#slip=${id}&w=80`, real, 58)).toEqual({ slip: id, width: 80 });
  });

  it("a program link loads; a broken one is refused at the link's width", async () => {
    const hash = await encodeShare({ source: "root = Card([])", width: 58 });
    expect(await readLink(`#${hash}`, ids, 80)).toEqual({ source: "root = Card([])", width: 58 });
    // An unknown or empty slip next to a program: the program wins.
    expect(await readLink(`#slip=&${hash}`, ids, 80)).toEqual({ source: "root = Card([])", width: 58 });
    expect(await readLink("#w=58&z=!!!", ids, 80)).toEqual({ rejected: BROKEN_LINK, width: 58 });
    expect(await readLink("#z=!!!", ids, 58)).toEqual({ rejected: BROKEN_LINK, width: 58 });
  });

  it("no slip, z or s: no link", async () => {
    expect(await readLink("", ids, 80)).toBeNull();
    expect(await readLink("#w=58", ids, 80)).toBeNull();
  });
});
