import { getSystemPrompt, type PaperWidth } from "../../src/index";

/** The agent guide Copy puts on the clipboard: the OpenUI system prompt for the current width. */
export const guideFor = (width: PaperWidth) => getSystemPrompt({ width });

/** The size line under the Copy agent guide button. It describes exactly the text that is copied. */
export function guideSizeText(width: PaperWidth): string {
  const n = guideFor(width).length;
  return `The guide is the OpenUI system prompt for this component library at ${width} mm, ${n.toLocaleString("en-US")} characters.`;
}
