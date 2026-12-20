import { small } from "./fonts.js";
import { Paper } from "./paper.js";
export function plot(
  p: Paper,
  x: number,
  y: number,
  w: number,
  values: unknown[],
  labels?: unknown[],
  bars = false,
) {
  const h = labels ? 96 : 52;
  const n = values.length;
  if (!n) return y;
  const data = values.map(Number);
  if (!data.every(Number.isFinite)) throw Error("Chart needs finite numbers");
  const low = Math.min(bars ? 0 : Infinity, ...data),
    high = Math.max(bars ? 0 : -Infinity, ...data);
  const range = high - low;
  if (!Number.isFinite(range)) throw Error("Chart range too large");
  const top = (v: number) =>
    y + Math.round((h - 4) * (range ? (high - v) / range : 0.5));
  const step = w / n;
  const center = (i: number) => x + Math.floor(step * (i + 0.5));
  const point = (i: number) =>
    labels ? center(i) : x + Math.round(((w - 4) * i) / Math.max(1, n - 1));
  p.reserve(y + h);
  if (bars) {
    if (step < 4) throw Error("Too many bars for paper width");
    const zero = top(0);
    p.fill(x, zero, w, 2);
    const width = Math.max(2, Math.min(48, Math.floor(step * 0.65)));
    data.forEach((v, i) => {
      const left = center(i) - Math.floor(width / 2),
        start = Math.min(top(v), zero),
        height = Math.abs(top(v) - zero);
      if (height > 3) p.frame(left, start, width, height, 2);
      for (let j = 0; j < height; j++)
        for (let k = j % 5; k < width; k += 5) p.dot(left + k, start + j);
    });
  } else {
    data.forEach((v, i) => {
      if (i) p.line(point(i - 1), top(data[i - 1]), point(i), top(v), 3);
      if (n === 1 || (labels && step >= 10))
        p.fill(Math.max(x, point(i) - 2), top(v) - 1, 6, 6);
    });
  }
  y += h;
  if (labels?.length) {
    const bins = Math.min(n, Math.floor(w / 48));
    const width = Math.floor(w / bins);
    let bottom = y;
    for (let i = 0; i < bins; i++) {
      const index = bins === 1 ? 0 : Math.round((i * (n - 1)) / (bins - 1));
      bottom = Math.max(
        bottom,
        p.text(labels[index], x + i * width, y + 5, width, small, "center"),
      );
    }
    y = bottom;
  }
  return y;
}
