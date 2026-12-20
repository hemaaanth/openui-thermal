import { expect, it, vi } from "vitest";
import {
  decodeEscpos,
  encodeEscpos,
  renderSlip,
  type RenderOptions,
} from "../src/index.js";

const source = 'root = Text("A")';

// Stack grayscale strips without gaps to exercise exact one-dot boundaries.
function atHeight(rows: number, options: RenderOptions = {}) {
  const images = [];
  for (let left = rows - 16; left > 0; left -= 2048)
    images.push('Image("strip","' + Math.min(left, 2048) + '")');
  return renderSlip(
    "root = Stack([" + images.join(",") + '],"column","none")',
    {
      ...options,
      loadImage: async (src) => ({
        width: 1,
        height: Number(src),
        gray: new Uint8Array(Number(src)),
      }),
    },
  );
}

it("warns above 300 mm and rejects above 600 mm without losing the preview", async () => {
  const short = await atHeight(2400);
  expect(short.heightMm).toBe(300);
  expect(short.issues).toEqual([]);
  for (const rows of [2401, 4800]) {
    const long = await atHeight(rows);
    expect(long.ok).toBe(true);
    expect(long.issues).toMatchObject([
      { severity: "warning", message: expect.stringContaining("300 mm") },
    ]);
    expect(long.escpos.byteLength).toBeGreaterThan(0);
  }
  const tooLong = await atHeight(4801);
  expect(tooLong.ok).toBe(false);
  expect(tooLong.issues).toMatchObject([
    {
      severity: "error",
      message: expect.stringMatching(/600\.125 mm.*600 mm/),
    },
  ]);
  expect(tooLong.escpos.byteLength).toBe(0);
  expect(tooLong.bitmap.height).toBe(4801);
  expect(tooLong.png.byteLength).toBeGreaterThan(0);
});

it("rejects a 300-row table by default and prints it only with a sufficient cap", async () => {
  const table =
    "root = Table(" +
    JSON.stringify(Array(10).fill("X")) +
    "," +
    JSON.stringify(Array(300).fill(Array(10).fill(1))) +
    ")";
  const rejected = await renderSlip(table);
  expect(rejected.heightMm).toBe(1055.375);
  expect(rejected.ok).toBe(false);
  expect(rejected.issues[0].message).toMatch(/1055\.375 mm.*600 mm/);
  expect(rejected.escpos.byteLength).toBe(0);
  const allowed = await renderSlip(table, { maxHeightMm: 1056 });
  expect(allowed.ok).toBe(true);
  expect(allowed.issues[0].severity).toBe("warning");
  expect(allowed.png).toEqual(rejected.png);
  expect(decodeEscpos(allowed.escpos).bitmap.height).toBe(8443);
});

it("honors a lower custom height cap", async () => {
  const r = await renderSlip(source, { maxHeightMm: 4 });
  expect(r.ok).toBe(false);
  expect(r.issues[0].message).toMatch(/5 mm.*4 mm/);
  expect(r.escpos.byteLength).toBe(0);
});

it("never raises the 16384-row ceiling", async () => {
  const atLimit = await atHeight(16384, { maxHeightMm: 5000 });
  expect(atLimit.ok).toBe(true);
  expect(atLimit.heightMm).toBe(2048);
  const above = await atHeight(16385, { maxHeightMm: 5000 });
  expect(above.ok).toBe(false);
  expect(above.issues[0].message).toMatch(/2048\.125 mm.*2048 mm.*16384 rows/);
  expect(above.escpos.byteLength).toBe(0);
});

it("keeps the preview and suppresses output for both failed render paths", async () => {
  const invalid = await renderSlip('root = Card([Text("A"), Heading()])');
  expect(invalid.ok).toBe(false);
  expect(invalid.escpos).toEqual(new Uint8Array(0));
  const expected = await renderSlip(source);
  expect(invalid.bitmap).toEqual(expected.bitmap);
  expect(invalid.png).toEqual(expected.png);
  const thrown = await renderSlip("root = Text(", { width: 58 });
  expect(thrown.ok).toBe(false);
  expect(thrown.escpos).toEqual(new Uint8Array(0));
  expect(thrown.bitmap.width).toBe(384);
  expect(thrown.png.byteLength).toBeGreaterThan(0);
});

it.each([
  ["width", 57],
  ["width", "80"],
  ["width", null],
  ["cut", "banana"],
  ["cut", null],
  ["partial", "false"],
  ["dither", "invalid"],
  ["feedLines", -1],
  ["feedLines", 1.5],
  ["feedLines", 256],
  ["maxHeightMm", 0],
  ["maxHeightMm", NaN],
  ["maxHeightMm", Infinity],
])("rejects invalid %s = %s before any image loading", async (key, value) => {
  const loadImage = vi.fn(async () => null);
  const r = await renderSlip('root = Image("alt","url")', {
    [String(key)]: value,
    loadImage,
  });
  expect(loadImage).not.toHaveBeenCalled();
  expect(r.ok).toBe(false);
  expect(r.issues[0].message).toContain(
    key === "width" ? "width must be 58 or 80" : String(key),
  );
  expect(r.escpos.byteLength).toBe(0);
});

it("rejects invalid cuts on the standalone encoder", () => {
  const bitmap = { width: 8, height: 1, data: Uint8Array.of(0) };
  expect(() =>
    encodeEscpos(bitmap, { cut: "banana" as RenderOptions["cut"] }),
  ).toThrow(/cut/);
});

it.each([0, -1, NaN, Infinity, -Infinity])(
  "resets timeoutMs %s to the default and uses 80 mm when width is omitted",
  async (timeoutMs) => {
    const r = await renderSlip(source, { timeoutMs });
    expect(r.ok).toBe(true);
    expect(r.width).toBe(80);
    expect(r.bitmap.width).toBe(576);
  },
);

it("enforces the 2000 ms default when timeoutMs is zero", async () => {
  vi.useFakeTimers();
  try {
    const job = renderSlip('root = Image("alt","url")', {
      timeoutMs: 0,
      loadImage: () => new Promise(() => {}),
    });
    await vi.advanceTimersByTimeAsync(1999);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    const r = await job;
    expect(r.ok).toBe(false);
    expect(r.issues[0].message).toMatch(/timed out/i);
    expect(r.escpos.byteLength).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("uses the initially validated options even across asynchronous image loading", async () => {
  const options: RenderOptions = {
    width: 58,
    cut: "none",
    feedLines: 0,
    loadImage: async () => {
      options.cut = "full";
      options.feedLines = 7;
      return null;
    },
  };
  const r = await renderSlip('root = Image("alt","url")', options);
  expect(r.ok).toBe(true);
  expect(decodeEscpos(r.escpos).events).toEqual([{ type: "init" }]);
});
