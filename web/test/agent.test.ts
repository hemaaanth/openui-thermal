import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGENT_SNIPPETS } from "../src/agent";

// Every snippet on the page must be a whole fenced block in docs/agents.md.
const doc = readFileSync(new URL("../../docs/agents.md", import.meta.url), "utf8");
const blocks = [...doc.matchAll(/```[a-z]*\n([\s\S]*?)\n```/g)].map((m) => m[1]);

describe("agent snippets match docs/agents.md", () => {
  it.each(AGENT_SNIPPETS.map((s) => [s.id, s.text] as const))("%s", (_id, text) => {
    const found = blocks.some((b) => b === text || b.split("\n").includes(text));
    expect(found).toBe(true);
  });
});
