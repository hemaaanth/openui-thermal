import {
  createLibrary,
  defineComponent,
  generateSystemPrompt,
} from "@openuidev/lang-core";
import { z } from "zod";
import { PAPER, type PaperWidth } from "./types.js";

const str = z.string(),
  opt = str.optional(),
  num = z.number(),
  children = z.array(z.any());
const scalar = z.union([str, num]);
const item = z.union([
  str,
  z.object({ label: str, checked: z.boolean().optional() }),
]);
const items = z.array(item);
function thermal(name: string, props: z.ZodRawShape, description: string) {
  return defineComponent({
    name,
    props: z.object(props),
    description,
    component: name,
  });
}
export const thermalLibrary = createLibrary({
  root: "Card",
  components: [
    thermal(
      "Card",
      { children, variant: opt },
      "Root paper slip. Put components in reading order.",
    ),
    thermal(
      "Stack",
      { children, direction: opt, gap: opt },
      "Vertical stack. Use row for side by side.",
    ),
    thermal("Row", { children }, "Side-by-side columns. Keep each short."),
    thermal("Heading", { text: str }, "Large bold heading."),
    thermal(
      "Text",
      {
        variant: str,
        value: opt,
        subtext: opt,
        subtextVariant: opt,
        size: opt,
      },
      'Use Text("text", "Body copy") or Text("Body copy"). Sizes xs, sm, md, lg.',
    ),
    thermal(
      "KeyValue",
      { pairs: z.array(z.array(scalar)) },
      'Pairs of label and value, e.g. [["From","Sam"]].',
    ),
    thermal(
      "List",
      { items: z.array(str), ordered: z.boolean().optional() },
      "Bullets or numbered steps.",
    ),
    thermal(
      "Checklist",
      { name: z.union([str, items]), items: items.optional(), label: opt },
      'Pen checkboxes. Use Checklist("tasks", [{label:"Call",checked:false}]).',
    ),
    thermal("Badge", { text: str, tone: opt }, "Short inverted status label."),
    thermal(
      "Col",
      { label: str, data: z.array(scalar), type: opt },
      "Table column, optional type number.",
    ),
    thermal(
      "Table",
      { columns: children, rows: z.array(z.array(scalar)).optional() },
      'Table([Col("Name",["Tea"]),Col("Cost",[2])]) or Table(headers,rows).',
    ),
    thermal("Series", { name: str, values: z.array(num) }, "Chart series."),
    thermal(
      "Chart",
      {
        type: z.enum(["bar", "line"]),
        labels: z.array(str),
        series: children,
        title: opt,
      },
      "Bar or line plot. Use Series(name,values) for each series.",
    ),
    thermal("Sparkline", { values: z.array(num) }, "Compact trend line."),
    thermal(
      "Stat",
      { label: str, value: scalar, change: scalar.optional() },
      "Large number with label and optional change.",
    ),
    thermal("Stats", { items: children }, "A row of Stat components."),
    thermal(
      "Progress",
      { label: str, value: num, max: num.optional() },
      "Progress bar, default max 100.",
    ),
    thermal("QR", { data: str, caption: opt }, "Scannable short URL or text."),
    thermal(
      "Divider",
      { label: opt, style: opt },
      "Rule. Style solid, double or dashed.",
    ),
    thermal(
      "Callout",
      {
        variant: str,
        title: str,
        description: opt,
        visible: z.boolean().optional(),
      },
      "Box. Use info, warning, critical, error or success.",
    ),
    thermal(
      "Timeline",
      { items: z.array(z.object({ time: str, title: str, description: opt })) },
      "Events in order.",
    ),
    thermal(
      "Image",
      { alt: str, src: opt },
      "Grayscale image from the host loader, with alternative text.",
    ),
  ],
});

export function getSystemPrompt({ width = 80 }: { width?: PaperWidth } = {}) {
  return generateSystemPrompt({
    library: thermalLibrary.toSpec(),
    promptOptions: {
      preamble: `Write a concise printed slip on ${width}mm paper. Body lines hold ${PAPER[width].cols} characters. Headings hold ${PAPER[width].cols / 2} characters per line. Use short labels and plain text.`,
      examples: [
        'root = Card([Heading("Today"), Checklist("tasks", [{label: "Buy milk", checked: false}])])',
      ],
      additionalRules: ["Use only static data and components. Avoid emoji."],
    },
  });
}
