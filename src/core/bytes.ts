import { zlibSync } from "fflate";
import type { Bitmap1, RenderOptions } from "./types.js";

function join(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const part of parts) {
    out.set(part, i);
    i += part.length;
  }
  return out;
}

function strideOf(b: Bitmap1) {
  const stride = Math.ceil(b.width / 8);
  if (
    !Number.isSafeInteger(b.width) ||
    b.width < 1 ||
    !Number.isSafeInteger(b.height) ||
    b.height < 1 ||
    stride * b.height !== b.data.length
  )
    throw Error("Invalid bitmap dimensions");
  return stride;
}

type JobOptions = Pick<RenderOptions, "cut" | "feedLines"> & {
  bandRows?: number;
};

export function encodeEscpos(
  bitmap: Bitmap1,
  options: JobOptions = {},
): Uint8Array {
  return prepareEscpos(options)(bitmap);
}

// Capture the job settings before rendering can yield to an image loader.
export function prepareEscpos({
  cut = "full",
  feedLines = 7,
  bandRows = 128,
}: JobOptions) {
  if (cut !== "full" && cut !== "partial" && cut !== "none")
    throw Error("cut must be full, partial or none");
  if (!Number.isInteger(feedLines) || feedLines < 0 || feedLines > 255)
    throw Error("feedLines must be an integer from 0 to 255");
  if (!Number.isInteger(bandRows) || bandRows < 1 || bandRows > 65535)
    throw Error("bandRows must be an integer from 1 to 65535");
  return (bitmap: Bitmap1): Uint8Array => {
    const stride = strideOf(bitmap);
    if (bitmap.width % 8 || stride > 65535)
      throw Error("ESC/POS requires whole bytes per row");
    const parts: Uint8Array[] = [Uint8Array.of(27, 64)];
    for (let y = 0; y < bitmap.height; y += bandRows) {
      const n = Math.min(bitmap.height - y, bandRows);
      parts.push(
        Uint8Array.of(29, 118, 48, 0, stride, stride >> 8, n, n >> 8),
        bitmap.data.subarray(y * stride, (y + n) * stride),
      );
    }
    if (feedLines) parts.push(Uint8Array.of(27, 100, feedLines));
    if (cut !== "none")
      parts.push(Uint8Array.of(29, 86, cut === "partial" ? 1 : 0));
    return join(parts);
  };
}

type PrinterEvent = { type: string; [k: string]: unknown };
export function decodeEscpos(bytes: Uint8Array): {
  bitmap: Bitmap1;
  events: PrinterEvent[];
} {
  let i = 0,
    width = 0,
    height = 0;
  const parts: Uint8Array[] = [],
    events: PrinterEvent[] = [];
  function byte() {
    if (i >= bytes.length) throw Error("Truncated ESC/POS command");
    return bytes[i++];
  }
  function word() {
    return byte() + 256 * byte();
  }
  while (i < bytes.length) {
    const prefix = byte(),
      command = byte();
    if (prefix === 27 && command === 64) events.push({ type: "init" });
    else if (prefix === 27 && command === 100)
      events.push({ type: "feed", lines: byte() });
    else if (prefix === 29 && command === 86) {
      const mode = byte();
      if (mode > 1) throw Error("Unsupported cut mode");
      events.push({ type: "cut", mode: mode ? "partial" : "full" });
    } else if (
      prefix === 29 &&
      command === 118 &&
      byte() === 48 &&
      byte() === 0
    ) {
      const stride = word(),
        rows = word(),
        end = i + stride * rows;
      if (
        !stride ||
        !rows ||
        end > bytes.length ||
        (width && width !== stride * 8)
      )
        throw Error("Invalid ESC/POS raster band");
      width = stride * 8;
      height += rows;
      parts.push(bytes.subarray(i, end));
      i = end;
    } else throw Error("Unknown ESC/POS command");
  }
  return { bitmap: { width, height, data: join(parts) }, events };
}

const u32 = (n: number) => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n);
function chunk(type: string, data: Uint8Array) {
  const payload = join([new TextEncoder().encode(type), data]);
  let crc = -1;
  for (const byte of payload) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return join([u32(data.length), payload, u32(~crc)]);
}

export function bitmapToPng(
  bitmap: Bitmap1,
  { scale = 1 }: { scale?: number } = {},
): Uint8Array {
  const stride = strideOf(bitmap);
  const w = bitmap.width * scale,
    h = bitmap.height * scale,
    row = 1 + Math.ceil(w / 8);
  if (!Number.isSafeInteger(scale) || scale < 1 || row * h > 64 * 1024 * 1024)
    throw Error("Invalid PNG size");
  // Filter byte 0 precedes each grayscale row. PNG uses 1 for white.
  const raw = new Uint8Array(row * h);
  for (let y = 0; y < bitmap.height; y++) {
    const start = y * scale * row;
    if (scale === 1) {
      for (let x = 0; x < stride; x++)
        raw[start + 1 + x] = ~bitmap.data[y * stride + x];
    } else {
      for (let x = 0; x < w; x++) {
        const src = Math.floor(x / scale);
        if (!(bitmap.data[y * stride + (src >> 3)] & (128 >> (src % 8))))
          raw[start + 1 + (x >> 3)] |= 128 >> (x % 8);
      }
      for (let i = 1; i < scale; i++)
        raw.copyWithin(start + i * row, start, start + row);
    }
  }
  return join([
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk("IHDR", join([u32(w), u32(h), Uint8Array.of(1, 0, 0, 0, 0)])),
    chunk("IDAT", zlibSync(raw)),
    chunk("IEND", new Uint8Array()),
  ]);
}
