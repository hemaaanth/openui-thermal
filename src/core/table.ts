import { isElementNode } from "@openuidev/lang-core";
import { body, bold, small } from "./fonts.js";
import { Paper, printable } from "./paper.js";

const numberLike = (value: string) => /^[-+]?[$€£]?\d[\d,.]*%?$/.test(value);
export function table(
  p: Paper,
  x: number,
  y: number,
  w: number,
  columns: unknown[],
  rows: unknown[],
) {
  if (!columns.length) return y;
  if (columns.length > 64 || columns.length * rows.length > 16384)
    throw Error("Table exceeds the slip limit");
  const cols = columns.map((col, i) => {
    const props = isElementNode(col) ? col.props : null;
    const values = (
      props && Array.isArray(props.data)
        ? props.data
        : rows.map((row) => (Array.isArray(row) ? row[i] : null))
    ).map(printable);
    const label = printable(props ? props.label : col);
    const numeric =
      props?.type === "number" ||
      (values.length > 0 && values.every(numberLike));
    return {
      label,
      values,
      numeric,
      need: Math.max(label.length, ...values.map((s) => s.length), 1),
    };
  });
  const n = cols.length;
  const rowCount = Math.max(...cols.map((c) => c.values.length));
  const gap = 12;
  const space = w - gap * (n - 1);
  // Switch to records if even three small characters per cell cannot fit.
  if (space < 3 * small.width * n) {
    for (let r = 0; r < rowCount; r++) {
      if (r) {
        p.fill(x, y + 4, w, 1);
        y += 10;
      }
      for (const col of cols)
        y = p.text(col.label + ": " + (col.values[r] ?? ""), x, y, w, body) + 4;
    }
    return y;
  }
  const font = space >= n * 5 * 12 ? body : small;
  const widths = cols.map((c) => Math.min(3, c.need));
  let spare =
    Math.floor(space / font.width) - widths.reduce((a, b) => a + b, 0);
  // Reserve enough room for numbers, then share the remaining cells.
  for (const numericOnly of [true, false]) {
    while (spare > 0) {
      const previous = spare;
      for (let i = 0; i < n && spare; i++)
        if ((!numericOnly || cols[i].numeric) && widths[i] < cols[i].need) {
          widths[i]++;
          spare--;
        }
      if (spare === previous) break;
    }
  }
  widths[0] += spare;
  const extra = space % font.width;
  for (let r = -1; r < rowCount; r++) {
    let left = x,
      bottom = y;
    for (const [i, col] of cols.entries()) {
      const width = widths[i] * font.width + (i === 0 ? extra : 0);
      const value = r < 0 ? col.label : col.values[r];
      bottom = Math.max(
        bottom,
        p.text(
          value,
          left,
          y,
          width,
          r < 0 && font === body ? bold : font,
          col.numeric ? "right" : "left",
        ),
      );
      left += width + gap;
    }
    y = bottom;
    if (r === -1) {
      p.fill(x, y + 4, w, 2);
      y += 11;
    } else if (r + 1 < rowCount) y += 6;
  }
  return y;
}
