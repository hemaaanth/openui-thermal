import {
  autoClose,
  createParser,
  createStreamingParser,
  evaluateRoot,
  parseExpression,
  split,
  tokenize,
  walkAST,
} from "@openuidev/lang-core";
import { thermalLibrary } from "./library.js";
import type { SlipIssue } from "./types.js";

const base = thermalLibrary.toJSONSchema();
const parser = createParser(base, "Card");
const assignment = /^[ \t]*[$\w]+[ \t]*=(?!=)/m;
const bare = /^[ \t]*[A-Z]\w*[ \t]*\(/m;

function position(source: string, index: number) {
  const lines = source.slice(0, index).split("\n");
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
}
export class SourceError extends Error {
  constructor(
    message: string,
    readonly location: { line: number; column: number },
  ) {
    super(message);
  }
}

// Retain offsets in the original response, including prose and Markdown.
function extract(source: string, partial: boolean) {
  const fence = /```(?:openui(?:-lang)?|oui)?[ \t]*\r?\n/i.exec(source);
  const start = fence ? fence.index + fence[0].length : 0;
  const end = fence ? source.indexOf("```", start) : -1;
  const body = source.slice(start, end < 0 ? undefined : end);
  const match =
    assignment.exec(body) ?? /\broot\s*=(?!=)/.exec(body) ?? bare.exec(body);
  if (!match && !partial)
    throw new SourceError(
      "Expected root = Card([...])",
      position(source, start),
    );
  const offset = start + (match?.index ?? 0);
  const prefix = match && bare.test(match[0]) ? "root = " : "";
  const text = prefix + body.slice(match?.index ?? 0);
  const locate = (i: number) =>
    position(source, offset + Math.max(0, i - prefix.length));
  function fail(message: string, i: number): never {
    throw new SourceError(message, locate(i));
  }
  const stack: string[] = [];
  const lastStatement =
    [...text.matchAll(new RegExp(assignment, "gm"))].at(-1)?.index ?? 0;
  let quote = "",
    until = text.length;
  const chars = text.split("");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === "#" || (c === "/" && text[i + 1] === "/")) {
      while (i < text.length && text[i] !== "\n") chars[i++] = " ";
      i--;
      continue;
    }
    if ("([{".includes(c)) {
      stack.push(")]}"["([{".indexOf(c)]);
      if (stack.length > 48) fail("Too many nested expressions", i);
    } else if (")]}".includes(c)) {
      if (stack.pop() !== c) fail("Unexpected " + c, i);
      // Ignore a same-line prose suffix on the last complete component.
      if (
        !stack.length &&
        i >= lastStatement &&
        c === ")" &&
        /^[ \t]+[a-zA-Z]/.test(text.slice(i + 1))
      ) {
        until = i + 1;
        break;
      }
    } else if (!stack.length && c === "\n") {
      if (
        i > lastStatement &&
        !text.slice(lastStatement, i).trimEnd().endsWith("=")
      ) {
        until = i;
        break;
      }
    } else if (
      c === "@" &&
      !/^@(Count|Sum|Min|Max|Avg|Round)\b/.test(text.slice(i))
    )
      fail("Only static slip expressions are supported", i);
    else if (c === "?" && text[i + 1] === "?") fail("Unexpected ?", i);
  }
  const code = chars.slice(0, until).join("").trimEnd();
  if (!partial && (quote || stack.length || code.endsWith("=")))
    fail(
      quote
        ? "Unclosed string"
        : stack.length
          ? "Expected " + stack.at(-1)
          : "Expected expression",
      code.length,
    );
  return { code, locate, fail };
}

export function readProgram(
  source: string,
  partial: boolean,
  issues: SlipIssue[],
  check: () => void,
) {
  if (typeof source !== "string" || source.length > 32768)
    throw Error("Expected at most 32768 characters of OpenUI source");
  const { code, locate, fail } = extract(source, partial);
  check();
  const tokens = tokenize(autoClose(code).text);
  if (tokens.length > 8192) fail("Too many tokens", 0);
  const statements = split(tokens);
  if (statements.length > 256) fail("Too many statements", 0);
  const graph = new Map<string, { refs: string[]; cost: number }>();
  const missing = new Set<string>();
  for (const statement of statements) {
    check();
    const refs: string[] = [];
    let cost = statement.tokens.length;
    const at = statement.start ?? 0;
    walkAST(parseExpression(statement.tokens), (node) => {
      if (node.k === "Ref") refs.push(node.n);
      if (node.k === "Str") cost += node.v.length;
      if (node.k === "Comp") {
        if (["Query", "Mutation", "Each", "Action"].includes(node.name))
          fail("Use static data on paper", at);
        if (
          !Object.hasOwn(thermalLibrary.components, node.name) &&
          !["Count", "Sum", "Min", "Max", "Avg", "Round"].includes(node.name)
        ) {
          if (issues.length >= 128) fail("Too many unknown components", at);
          missing.add(node.name);
          const index =
            statement.tokens.find((t) => t.v === node.name)?.start ?? at;
          issues.push({
            severity: "warning",
            component: node.name,
            message: "Unknown component " + node.name,
            ...locate(index),
          });
        }
      }
    });
    graph.set(statement.id, { refs, cost });
  }
  // Bound the expanded tree before OpenUI resolves shared or circular references.
  const totals = new Map<string, number>();
  const active = new Set<string>();
  function measure(id: string): number {
    const cached = totals.get(id);
    if (cached !== undefined) return cached;
    if (active.has(id) || active.size >= 48)
      fail("Cyclic or deeply nested references", 0);
    active.add(id);
    const node = graph.get(id);
    let cost = node?.cost ?? 1;
    for (const child of node?.refs ?? []) {
      cost += measure(child);
      if (cost > 65536) fail("Expanded slip exceeds limit", 0);
    }
    active.delete(id);
    totals.set(id, cost);
    return cost;
  }
  for (const id of graph.keys()) measure(id);
  check();
  // Unknown components are normally dropped. Empty local schemas preserve their positions.
  const schema = missing.size
    ? { ...base, properties: { ...base.properties }, $defs: { ...base.$defs } }
    : base;
  for (const name of missing) {
    schema.properties![name] = { $ref: "#/$defs/" + name };
    schema.$defs![name] = { type: "object", properties: {} };
  }
  const parsed = partial
    ? createStreamingParser(schema, "Card").set(code, false)
    : (missing.size ? createParser(schema, "Card") : parser).parse(code);
  check();
  for (const e of parsed.meta.errors) {
    if (issues.length >= 256) fail("Too many component errors", 0);
    if (missing.has(e.component) && e.code === "excess-args") continue;
    const stmt = statements.find((s) => s.id === e.statementId);
    const index =
      stmt?.tokens.find((t) => t.v === e.component)?.start ?? stmt?.start ?? 0;
    issues.push({
      severity: partial ? "warning" : (e.severity ?? "error"),
      component: e.component,
      message: e.message,
      ...locate(index),
    });
  }
  if (!partial && parsed.meta.unresolved.length) {
    const name = parsed.meta.unresolved[0];
    fail(
      "Unresolved reference " + name,
      tokens.find((t) => t.v === name)?.start ?? 0,
    );
  }
  const root = evaluateRoot(parsed, {
    ctx: {
      getState: () => undefined,
      resolveRef: () => undefined,
      reportError: (message) => fail(message, 0),
    },
    library: thermalLibrary,
    store: null,
  });
  if (!root && !partial && !issues.some((i) => i.severity === "error"))
    fail("Missing root component", 0);
  return root;
}
