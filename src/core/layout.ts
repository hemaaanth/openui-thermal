import { isElementNode } from "@openuidev/lang-core";
import { body, bold, small, large } from "./fonts.js";
import { Paper, printable, wrap } from "./paper.js";
import type { RenderOptions, SlipIssue } from "./types.js";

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
        const gap =
          (
            { none: 0, xs: 4, s: 8, m: 12, l: 16, xl: 24, "2xl": 32 } as Record<
              string,
              number
            >
          )[String(a.gap)] ?? 12;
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
        return p.text(a.text, x, y, w, large);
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
        for (const line of wrap(a.text, Math.floor((w - 28) / 12))) {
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
        function rule(left: number, width: number) {
          if (style === "dashed") {
            for (let i = 0; i < width; i += 16)
              p.fill(left + i, y + 9, Math.min(9, width - i), 2);
          } else if (style === "double") {
            p.fill(left, y + 6, width, 2);
            p.fill(left, y + 12, width, 2);
          } else p.fill(left, y + 9, width, 2);
        }
        if (!label) {
          rule(x, w);
          return y + 20;
        }
        const side = Math.max(12, Math.floor((w - label.length * 8 - 20) / 2));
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
      default:
        return p.text("[" + node.typeName + "]", x, y, w, small);
    }
  }
}
