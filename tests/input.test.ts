import { it, expect } from "vitest";
import * as fc from "fast-check";
import {
  renderSlip,
  decodeEscpos,
  encodeEscpos,
  bitmapToPng,
  PAPER,
  getSystemPrompt,
} from "../src/index.js";
import { PNG } from "pngjs";

it("accepts markdown, prose, bare components and comments", async () => {
  const expected = await renderSlip('root = Text("Hello")');
  for (const input of [
    'Here you go!\n```openui-lang\nroot = Text("Hello")\n```\nEnjoy!',
    'Today\nroot = Text("Hello") // comment\nHave a nice day!',
    'Text("Hello")',
    'root = Text("Hel" + "lo")',
    'root = Text(message)\nmessage = "Hello"',
  ]) {
    const result = await renderSlip(input);
    expect(result.ok).toBe(true);
    expect(result.bitmap).toEqual(expected.bitmap);
  }
  expect(getSystemPrompt({ width: 58 })).toContain("32 characters");
});
it("keeps an unknown component in its own place", async () => {
  const result = await renderSlip(
    'root = Card([Text("Top"), Future("x"), Text("End")])',
  );
  expect(result.ok).toBe(true);
  expect(result.issues).toMatchObject([
    { severity: "warning", component: "Future" },
  ]);
  expect(result.bitmap).toEqual(
    (
      await renderSlip(
        'root = Card([Text("Top"), Text("[Future]", "small"), Text("End")])',
      )
    ).bitmap,
  );
});
it("reports original source coordinates including prose and fences", async () => {
  const r = await renderSlip(
    'Here\n```openui-lang\nroot = Card([\n  Text("ok"]\n```',
  );
  expect(r.ok).toBe(false);
  expect(r.issues[0]).toMatchObject({ severity: "error", line: 4, column: 12 });
  const missing = await renderSlip("root = Card([a])\na = Heading()");
  expect(missing.ok).toBe(false);
  expect(missing.issues[0]).toMatchObject({
    line: 2,
    column: 5,
    component: "Heading",
  });
});
it("keeps the complete prefix as the next component streams", async () => {
  const source = 'root = Card([Text("Top"), Text(';
  const r = await renderSlip(source, { partial: true });
  expect(r.ok).toBe(true);
  expect(r.bitmap).toEqual((await renderSlip('root = Text("Top")')).bitmap);
  expect((await renderSlip(source)).ok).toBe(false);
});
it("bounds hostile input before expanding references", async () => {
  const bomb =
    "root = Card([a0])\n" +
    Array.from(
      { length: 28 },
      (_, i) => "a" + i + " = Stack([a" + (i + 1) + ", a" + (i + 1) + "])",
    ).join("\n");
  for (const s of [
    "x".repeat(33000),
    "root=Card(" + "[".repeat(30000),
    bomb,
    "root=Card([root])",
    'root = Text("oops',
    "root = Card([???])",
    'root=Text(@Repeat("a",100000000))',
  ]) {
    const start = performance.now();
    const r = await renderSlip(s, { timeoutMs: 100 });
    expect(r.ok).toBe(false);
    expect(performance.now() - start).toBeLessThan(300);
  }
});
it("returns a timeout issue for a stalled loader", async () => {
  const start = performance.now();
  const r = await renderSlip('root = Image("stamp","id")', {
    timeoutMs: 30,
    loadImage: () => new Promise(() => {}),
  });
  expect(r.ok).toBe(false);
  expect(r.issues[0].message).toMatch(/timed out/i);
  expect(performance.now() - start).toBeLessThan(400);
});
it("never rejects arbitrary text or hostile OpenUI fragments", async () => {
  const hostile = fc
    .array(
      fc.constantFrom(
        "Card([",
        "Text(",
        "@",
        "\\",
        "[",
        "\n",
        "]",
        '")',
        "null",
        ")",
        "❤️",
        "{",
        '"',
        "?",
        "a",
        "!!",
        ",",
      ),
      { maxLength: 120 },
    )
    .map((parts) => "root = " + parts.join(""));
  await fc.assert(
    fc.asyncProperty(
      fc.oneof(
        fc.string({ unit: "grapheme" }),
        hostile,
        fc.string().map((s) => "root = Text(" + JSON.stringify(s) + ")"),
      ),
      fc.constantFrom(58 as const, 80 as const),
      fc.boolean(),
      async (s, width, partial) => {
        const start = performance.now();
        const r = await renderSlip(s, { width, partial, timeoutMs: 100 });
        expect(performance.now() - start).toBeLessThan(500);
        expect(r.bitmap.width).toBe(PAPER[width].dots);
        expect(r.bitmap.data.length).toBe(
          (r.bitmap.width * r.bitmap.height) / 8,
        );
        expect(r.ok).toBe(!r.issues.some((i) => i.severity === "error"));
        if (!r.ok) expect(r.escpos.byteLength).toBe(0);
      },
    ),
    { numRuns: 250 },
  );
});
it("round trips arbitrary byte-aligned raster data across band boundaries", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 84 }),
      fc.integer({ min: 1, max: 300 }),
      fc.integer({ min: 1, max: 260 }),
      fc.uint8Array({ minLength: 20, maxLength: 1024 }),
      (stride, height, bandRows, seed) => {
        const data = Uint8Array.from(
          { length: stride * height },
          (_, i) => seed[i % seed.length],
        );
        const bitmap = { width: stride * 8, height, data };
        const job = decodeEscpos(
          encodeEscpos(bitmap, { bandRows, cut: "partial", feedLines: 3 }),
        );
        expect(job.bitmap.width).toBe(bitmap.width);
        expect(job.bitmap.height).toBe(height);
        expect(Buffer.from(job.bitmap.data).equals(data)).toBe(true);
        expect(job.events).toEqual([
          { type: "init" },
          { type: "feed", lines: 3 },
          { type: "cut", mode: "partial" },
        ]);
      },
    ),
  );
});
it("emits exactly the requested feed and cut and rejects truncated commands", () => {
  const b = { width: 8, height: 2, data: Uint8Array.of(128, 1) };
  const bytes = encodeEscpos(b, { feedLines: 0, cut: "none", bandRows: 1 });
  expect([...bytes]).toEqual([
    27, 64, 29, 118, 48, 0, 1, 0, 1, 0, 128, 29, 118, 48, 0, 1, 0, 1, 0, 1,
  ]);
  expect(() => decodeEscpos(bytes.slice(0, -1))).toThrow();
  expect(() => encodeEscpos(b, { bandRows: 0 })).toThrow();
  const scaled = PNG.sync.read(Buffer.from(bitmapToPng(b, { scale: 2 })));
  expect(scaled.width).toBe(16);
  expect(scaled.height).toBe(4);
  expect([
    scaled.data[0],
    scaled.data[4],
    scaled.data[8],
    scaled.data.at(-4),
  ]).toEqual([0, 0, 255, 0]);
});

it("preserves text while a QR payload is still empty", async () => {
  const r = await renderSlip('root = Card([Text("prefix"), QR("', {
    partial: true,
  });
  expect(r.ok).toBe(true);
  expect(r.bitmap.data.some(Boolean)).toBe(true);
});
it("ignores prose on the same line after a complete slip", async () => {
  const r = await renderSlip(
    'Here is your slip: root = Text("ok") Hope it\'s useful!',
  );
  expect(r.bitmap).toEqual((await renderSlip('root = Text("ok")')).bitmap);
});
it("returns no job on a syntax error, even with feed and cut disabled", async () => {
  const r = await renderSlip("root = Text(", { cut: "none", feedLines: 0 });
  expect(r.ok).toBe(false);
  expect(r.escpos).toEqual(new Uint8Array(0));
});
it("evaluates a built-in function on a forward reference with OpenUI", async () => {
  const r = await renderSlip(
    'root = Text("Jobs: " + @Count(items))\nitems = ["a","b"]',
  );
  expect(r.issues).toEqual([]);
  expect(r.bitmap).toEqual((await renderSlip('root = Text("Jobs: 2")')).bitmap);
});
