import { image, qr } from "./media.js";
import { plot } from "./plot.js";
import { table } from "./table.js";
import { isElementNode } from "@openuidev/lang-core";
import { body, bold, small, large } from "./fonts.js";
import { Paper, printable, wrap } from "./paper.js";
import type { RenderOptions, SlipIssue } from "./types.js";

const gaps = new Map(
  Object.entries({ none: 0, xs: 4, s: 8, m: 12, l: 16, xl: 24, "2xl": 32 }),
);
const array = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];
function fields(value: unknown): Record<string, unknown> {
  if (isElementNode(value)) return value.props;
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

export class Layout {
  constructor(
    private p: Paper,
    private options: RenderOptions,
    private issues: SlipIssue[],
    private deadline: number,
  ) {}
  async draw(node: unknown, x: number, y: number, w: number): Promise<number> {
    const p = this.p;
    p.reserve(y);
    if (!isElementNode(node))
      return typeof node === "string" ? p.text(node, x, y, w) : y;
    const a = node.props;
    switch (node.typeName) {
      case "Row":
      case "Stats":
      case "Stack":
      case "Card": {
        const items = array(a.children ?? a.items).filter((v) => v != null);
        const gap = gaps.get(String(a.gap)) ?? 12;
        const row =
          node.typeName === "Row" ||
          node.typeName === "Stats" ||
          a.direction === "row";
        const count = row
          ? Math.max(
              1,
              Math.min(items.length, Math.floor((w + gap) / (112 + gap))),
            )
          : 1;
        const width = Math.floor((w - gap * (count - 1)) / count);
        let bottom = y;
        for (let i = 0; i < items.length; i++) {
          if (i % count === 0 && i) y = bottom + gap;
          bottom = Math.max(
            bottom,
            await this.draw(
              items[i],
              x + (i % count) * (width + gap),
              y,
              width,
            ),
          );
        }
        return bottom;
      }
      case "Heading":
        return w === p.width
          ? p.display(a.text, x, y, w)
          : p.text(a.text, x, y, w, large);
      case "Text": {
        const standard =
          a.value != null && (a.variant === "text" || a.variant === "number");
        const style = standard ? a.size : a.value;
        const font =
          style === "xs" || style === "muted" || style === "small"
            ? small
            : style === "lg"
              ? large
              : style === "bold"
                ? bold
                : body;
        y = p.text(standard ? a.value : a.variant, x, y, w, font);
        return a.subtext ? p.text(a.subtext, x, y + 4, w, small) : y;
      }
      case "KeyValue": {
        const pairs = array(a.pairs).map(array);
        const keyWidth = Math.min(
          Math.floor((w * 0.4) / 12) * 12,
          Math.max(1, ...pairs.map((pair) => printable(pair[0]).length)) * 12,
        );
        for (const [i, [key, value]] of pairs.entries()) {
          if (i) y += 6;
          y = Math.max(
            p.text(key, x, y, keyWidth, bold),
            p.text(value, x + keyWidth + 12, y, w - keyWidth - 12),
          );
        }
        return y;
      }
      case "List":
      case "Checklist": {
        const check = node.typeName === "Checklist";
        if (a.label) y = p.text(a.label, x, y, w, bold) + 10;
        for (const [i, item] of array(a.items ?? a.name).entries()) {
          const data = fields(item);
          if (i) y += check ? 16 : 6;
          const label = data.label ?? item;
          if (check) {
            p.frame(x, y, 36, 36, 3);
            if (data.checked === true) {
              p.line(x + 7, y + 17, x + 14, y + 24, 4);
              p.line(x + 14, y + 24, x + 26, y + 8, 4);
            }
            y = Math.max(y + 36, p.text(label, x + 48, y + 6, w - 48));
          } else {
            const mark = a.ordered ? i + 1 + "." : "";
            const indent = mark ? 12 * (mark.length + 1) : 24;
            if (mark) p.text(mark, x, y, indent, bold);
            else p.fill(x + 4, y + 9, 7, 7);
            y = p.text(label, x + indent, y, w - indent);
          }
        }
        return y;
      }
      case "Badge": {
        const prefix =
          a.tone === "critical" || a.tone === "error"
            ? "!! "
            : a.tone === "warning"
              ? "! "
              : a.tone === "success"
                ? "OK "
                : "";
        for (const line of wrap(
          prefix + printable(a.text),
          Math.floor((w - 28) / 12),
        )) {
          const width = line.length * 12 + 28;
          for (let j = 0; j < 34; j++) {
            const inset = Math.round(17 - Math.sqrt(17 ** 2 - (j - 16.5) ** 2));
            p.fill(x + inset, y + j, width - 2 * inset, 1);
          }
          p.text(line, x + 14, y + 5, width - 28, bold, "left", true);
          y += 38;
        }
        return y - 4;
      }
      case "Divider": {
        const short =
          !a.style && ["solid", "double", "dashed"].includes(String(a.label));
        const style = short ? a.label : a.style;
        const label = short ? "" : printable(a.label);
        const mid = y + (label ? 2 + small.height / 2 : 10);
        function rule(left: number, width: number) {
          if (style === "dashed") {
            for (let i = 0; i < width; i += 16)
              p.fill(left + i, mid - 1, Math.min(9, width - i), 2);
          } else if (style === "double") {
            p.fill(left, mid - 4, width, 2);
            p.fill(left, mid + 2, width, 2);
          } else p.fill(left, mid - 1, width, 2);
        }
        if (!label) {
          rule(x, w);
          return y + 20;
        }
        const side = Math.max(
          12,
          Math.floor((w - label.length * small.width - 20) / 2),
        );
        rule(x, side);
        rule(x + w - side, side);
        return (
          p.text(
            label,
            x + side + 8,
            y + 2,
            w - 2 * (side + 8),
            small,
            "center",
          ) + 2
        );
      }
      case "Table":
        return table(p, x, y, w, array(a.columns), array(a.rows));
      case "QR":
        if (this.options.partial && !a.data) return y;
        return qr(p, x, y, w, String(a.data ?? ""), a.caption);
      case "Image": {
        if (this.options.partial && node.partial) return y;
        const bottom = await image(
          p,
          x,
          y,
          w,
          String(a.src ?? a.alt ?? ""),
          this.options,
          this.deadline,
        );
        if (bottom !== null) return bottom;
        this.issues.push({
          severity: "warning",
          component: "Image",
          message: "Image unavailable. Printed alternative text.",
        });
        return p.text("[Image] " + printable(a.alt), x, y, w, small);
      }
      case "Stat": {
        y = p.text(a.label, x, y, w, small);
        y =
          printable(a.value).length * 24 <= w
            ? p.display(a.value, x, y + 3, w)
            : p.text(a.value, x, y + 3, w, large);
        return a.change != null ? p.text(a.change, x, y + 3, w, body) : y;
      }
      case "Progress": {
        const max = Number(a.max ?? 100),
          v = Number(a.value);
        if (!(max > 0 && Number.isFinite(v)))
          throw Error("Invalid progress value or maximum");
        const fraction = Math.min(1, Math.max(0, v / max));
        y =
          p.text(
            printable(a.label) + "  " + Math.round(fraction * 100) + "%",
            x,
            y,
            w,
            bold,
          ) + 6;
        p.frame(x, y, w, 18);
        p.fill(x + 4, y + 4, Math.round((w - 8) * fraction), 10);
        return y + 18;
      }
      case "Sparkline":
        return plot(p, x, y, w, array(a.values));
      case "Chart": {
        if (a.title) y = p.text(a.title, x, y, w, bold) + 10;
        const series = array(a.series);
        const sets =
          typeof series[0] === "number"
            ? [{ values: series }]
            : series.map(fields);
        for (const [i, set] of sets.entries()) {
          if (i) y += 14;
          if (set.name) y = p.text(set.name, x, y, w, small) + 6;
          y = plot(
            p,
            x,
            y,
            w,
            array(set.values),
            array(a.labels),
            a.type === "bar",
          );
        }
        return y;
      }
      case "Timeline": {
        const items = array(a.items);
        let prev = y;
        for (const [i, item] of items.entries()) {
          const { time, title, description } = fields(item);
          if (i) y += 14;
          const mid = y + small.height / 2;
          if (i) p.fill(x + 5, prev, 2, mid - prev);
          p.fill(x + 1, mid - 5, 10, 10);
          p.fill(x + 3, mid - 7, 6, 14);
          prev = mid;
          y = p.text(time, x + 24, y, w - 24, small) + 2;
          y = p.text(title, x + 24, y, w - 24, bold);
          if (description) y = p.text(description, x + 24, y + 2, w - 24, body);
        }
        return y;
      }
      case "Callout": {
        if (a.visible === false) return y;
        const top = y;
        const critical = a.variant === "error" || a.variant === "critical";
        const warning = a.variant === "warning";
        const inset = warning ? 16 : 12;
        const inside = w - 2 * inset;
        y += inset;
        if (critical) {
          for (const line of wrap(a.title, Math.floor(inside / 12))) {
            p.fill(x + 4, y - 5, w - 8, 34);
            p.text(line, x + inset, y, inside, bold, "left", true);
            y += 38;
          }
          y -= 8;
        } else {
          y = p.text(
            (warning ? "! " : a.variant === "success" ? "OK  " : "") +
              printable(a.title),
            x + inset,
            y,
            inside,
            bold,
          );
        }
        if (a.description) y = p.text(a.description, x + inset, y + 6, inside);
        y += inset;
        p.frame(x, top, w, y - top, critical ? 3 : 2);
        if (warning) p.frame(x + 5, top + 5, w - 10, y - top - 10);
        if (a.variant === "success") p.fill(x + 4, top + 4, 3, y - top - 8);
        return y;
      }
      default:
        return p.text("[" + node.typeName + "]", x, y, w, small);
    }
  }
}
