import qrcode from "qrcode-generator";
import { small } from "./fonts.js";
import type { Paper } from "./paper.js";
import type { RenderOptions } from "./types.js";

export function qr(
  p: Paper,
  x: number,
  y: number,
  w: number,
  value: string,
  caption: unknown,
) {
  const bytes = new TextEncoder().encode(value);
  if (!bytes.length || bytes.length > 2048)
    throw Error("QR needs 1 to 2048 UTF-8 bytes");
  const code = qrcode(0, "M");
  // Byte mode consumes the low byte of each code unit.
  code.addData(String.fromCharCode(...bytes), "Byte");
  code.make();
  const n = code.getModuleCount();
  const unit = Math.min(7, Math.floor(w / (n + 8)));
  if (unit < 3)
    throw Error("QR too dense. Shorten the data or use a wider column.");
  const left = x + Math.floor((w - n * unit) / 2);
  y += 4 * unit;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (code.isDark(r, c)) p.fill(left + c * unit, y + r * unit, unit, unit);
  y += (n + 4) * unit;
  return caption ? p.text(caption, x, y, w, small, "center") : y;
}

const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export async function image(
  p: Paper,
  x: number,
  y: number,
  w: number,
  src: string,
  options: RenderOptions,
  deadline: number,
) {
  if (!options.loadImage || !src) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const image = await Promise.race([
    options.loadImage(src).catch(() => null),
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(Error("Render timed out")),
        Math.max(1, deadline - performance.now()),
      );
    }),
  ]).finally(() => clearTimeout(timer));
  p.check();
  if (!image) return null;
  const { width, height, gray } = image;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width * height !== gray.length
  )
    return null;
  const scale = Math.min(1, w / width, 2048 / height);
  const cols = Math.max(1, Math.floor(width * scale)),
    rows = Math.max(1, Math.floor(height * scale));
  const left = x + Math.floor((w - cols) / 2);
  p.reserve(y + rows);
  const dither = options.dither ?? "floyd-steinberg";
  let current = new Float32Array(cols + 2);
  for (let row = 0; row < rows; row++) {
    p.check();
    const next = new Float32Array(cols + 2);
    for (let col = 0; col < cols; col++) {
      const level =
        gray[
          Math.floor((row * height) / rows) * width +
            Math.floor((col * width) / cols)
        ] + current[col + 1];
      const threshold =
        dither === "ordered" ? 8 + 16 * bayer[(row % 4) * 4 + (col % 4)] : 128;
      const black = level < threshold;
      if (black) p.dot(left + col, y + row);
      if (dither === "floyd-steinberg") {
        const error = (level - (black ? 0 : 255)) / 16;
        current[col + 2] += 7 * error;
        next[col] += 3 * error;
        next[col + 1] += 5 * error;
        next[col + 2] += error;
      }
    }
    current = next;
  }
  return y + rows;
}
