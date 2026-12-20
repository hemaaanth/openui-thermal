import { body, bold, large } from "./fonts.js";
import {
  DOTS_PER_MM,
  HARD_MAX_HEIGHT_MM,
  MAX_HEIGHT_ROWS,
  type Bitmap1,
} from "./types.js";

export function printable(value: unknown) {
  return Array.from(
    String(value ?? "")
      .normalize("NFC")
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, "-")
      .replace(/\r\n?/g, "\n")
      .replace(/\t/g, " "),
    (ch) => (ch.length === 1 ? ch : "�"),
  ).join("");
}

export function wrap(value: unknown, cols: number) {
  cols = Math.max(1, cols);
  const lines: string[] = [];
  for (let line of printable(value).split("\n")) {
    while (line.length > cols) {
      const at = line.lastIndexOf(" ", cols);
      const n = at > 0 ? at : cols;
      lines.push(line.slice(0, n));
      line = line.slice(n).trimStart();
    }
    lines.push(line);
  }
  return lines;
}

export class Paper {
  private data: Uint8Array;
  constructor(
    readonly width: number,
    readonly check: () => void,
  ) {
    this.data = new Uint8Array((width / 8) * 512);
  }
  reserve(height: number) {
    this.check();
    if (height > MAX_HEIGHT_ROWS)
      throw Error(
        `Slip needs at least ${height / DOTS_PER_MM} mm, exceeding the hard limit of ${HARD_MAX_HEIGHT_MM} mm (${MAX_HEIGHT_ROWS} rows).`,
      );
    if ((height * this.width) / 8 > this.data.length) {
      const expanded = new Uint8Array(
        Math.max(this.data.length * 2, (height * this.width) / 8),
      );
      expanded.set(this.data);
      this.data = expanded;
    }
  }
  finish(height: number): Bitmap1 {
    this.reserve(height);
    return {
      width: this.width,
      height,
      data: this.data.slice(0, (height * this.width) / 8),
    };
  }
  dot(x: number, y: number, black = true) {
    if (x < 0 || x >= this.width || y < 0) return;
    const i = (y * this.width) / 8 + (x >> 3),
      mask = 128 >> (x % 8);
    if (black) this.data[i] |= mask;
    else this.data[i] &= ~mask;
  }
  fill(x: number, y: number, w: number, h: number, black = true) {
    this.reserve(y + h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) this.dot(x + i, y + j, black);
  }
  frame(x: number, y: number, w: number, h: number, t = 2) {
    this.fill(x, y, w, t);
    this.fill(x, y + h - t, w, t);
    this.fill(x, y, t, h);
    this.fill(x + w - t, y, t, h);
  }
  line(x: number, y: number, x2: number, y2: number, t = 2) {
    const n = Math.max(Math.abs(x2 - x), Math.abs(y2 - y), 1);
    for (let i = 0; i <= n; i++)
      this.fill(
        Math.round(x + ((x2 - x) * i) / n),
        Math.round(y + ((y2 - y) * i) / n),
        t,
        t,
      );
  }
  display(value: unknown, x: number, y: number, w: number) {
    return this.text(value, x, y, w, bold, "left", false, 2);
  }
  text(
    value: unknown,
    x: number,
    y: number,
    w: number,
    font = body,
    align: "left" | "right" | "center" = "left",
    invert = false,
    scale = 1,
  ) {
    const stride = Math.ceil(font.width / 8);
    const width = font.width * scale,
      height = font.height * scale;
    for (const line of wrap(value, Math.floor(w / width))) {
      this.reserve(y + height);
      const space = w - line.length * width;
      let left =
        x +
        (align === "right"
          ? space
          : align === "center"
            ? Math.floor(space / 2)
            : 0);
      for (const ch of line) {
        let idx = font.chars.indexOf(ch);
        if (idx < 0) idx = font.chars.indexOf("�");
        let offset = idx * stride * font.height;
        for (let j = 0; j < font.height; j++, offset += stride)
          for (let i = 0; i < font.width; i++)
            if (font.bits.charCodeAt(offset + (i >> 3)) & (128 >> (i % 8))) {
              if (scale === 2) {
                this.fill(
                  left + 2 * i,
                  y + 2 * j,
                  i + 1 === font.width ? 2 : 3,
                  j + 1 === font.height ? 2 : 4,
                );
                continue;
              }
              this.dot(left + i, y + j, !invert);
              // Widen vertical stems without consuming the space between cells.
              if (font !== body && font !== bold && font !== large) continue;
              if (i + 1 < font.width) this.dot(left + i + 1, y + j, !invert);
              if (font !== body && j + 1 < font.height)
                this.dot(left + i, y + j + 1, !invert);
            }
        left += width;
      }
      y += height + 4;
    }
    return y - 4;
  }
}
