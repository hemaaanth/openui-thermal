import { sourceTooLarge } from "./limits";

// A small line tokenizer for OpenUI Lang, for the editor's colours only. It never
// decides what prints: the renderer parses the source itself.

export type TokenKind = "name" | "comp" | "str" | "num" | "punct" | "text";
export type Token = [kind: TokenKind, text: string];

const TOKEN =
  /("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(-?\d+(?:\.\d+)?)|([A-Za-z_][\w-]*)|(\s+)|([^\sA-Za-z_\d"']+|.)/g;

/** Splits one source line into coloured tokens. The token texts join back to the line exactly. */
export function highlightLine(line: string): Token[] {
  const out: Token[] = [];
  // The name being defined: `title = Heading(...)`.
  const def = /^(\s*)([A-Za-z_][\w-]*)(?=\s*=(?!=))/.exec(line);
  let at = 0;
  if (def) {
    if (def[1]) out.push(["text", def[1]]);
    out.push(["name", def[2]]);
    at = def[0].length;
  }
  TOKEN.lastIndex = at;
  for (let m = TOKEN.exec(line); m; m = TOKEN.exec(line)) {
    if (m[1] !== undefined) out.push(["str", m[1]]);
    else if (m[2] !== undefined) out.push(["num", m[2]]);
    else if (m[3] !== undefined) {
      const word = m[3];
      const call = line[TOKEN.lastIndex] === "(";
      if (call && /^[A-Z]/.test(word)) out.push(["comp", word]);
      else if (word === "true" || word === "false" || word === "null") out.push(["num", word]);
      else out.push(["text", word]);
    } else if (m[4] !== undefined) out.push(["text", m[4]]);
    else out.push(["punct", m[5]]);
  }
  return out;
}

/**
 * What the editor draws under the caret. Within the limits: one row of coloured
 * tokens per source line. Over them: the whole text as one plain block, so the
 * text stays readable and editable while the page says why it does not print.
 * The plain block costs one node, however many lines there are.
 */
export type EditorRows = { plain: true; text: string } | { plain: false; rows: Token[][] };
export function editorRows(source: string): EditorRows {
  if (sourceTooLarge(source)) return { plain: true, text: source };
  return { plain: false, rows: source.split("\n").map(highlightLine) };
}
