// Agent setup snippets. Source of truth: docs/agents.md (owned by the CLI/MCP unit).
// PLACEHOLDER until docs/agents.md lands on main. Replace both strings with its exact text.
export const AGENT_DOCS_READY = false;

export const MCP_SNIPPET = `{
  "mcpServers": {
    "thermal": {
      "command": "npx",
      "args": ["-y", "openui-thermal", "mcp"]
    }
  }
}`;

export const CLI_SNIPPET = `npx openui-thermal print slip.oui --width 80`;
