// Agent setup snippets. Exact text copied from docs/agents.md (owned by the
// CLI/MCP unit). Checked against unit-2-agent-interface at 78de00a: same text.
// If docs/agents.md changes, copy the new text here. This is the only file to edit.
export const AGENT_DOCS_READY = true;

// docs/agents.md, section "Cursor" (same shape works for most MCP clients).
export const MCP_LABEL = "MCP config (Cursor and most clients)";
export const MCP_SNIPPET = `{
  "mcpServers": {
    "thermal": {
      "command": "node",
      "args": ["/path/to/openui-thermal/dist/cli/index.js", "mcp"],
      "env": { "DO_NOT_TRACK": "1" }
    }
  }
}`;

// docs/agents.md, section "Claude Code".
export const CLI_LABEL = "Claude Code, from the repo folder";
export const CLI_SNIPPET = `claude mcp add --scope project --transport stdio thermal --env DO_NOT_TRACK=1 -- node "$PWD/dist/cli/index.js" mcp`;
