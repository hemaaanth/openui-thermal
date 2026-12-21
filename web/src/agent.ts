// Agent setup snippets shown on the page. docs/agents.md on main is the source
// of truth; each `text` is copied from one fenced block there, character for
// character. web/test/agent.test.ts fails if a snippet drifts from the doc.
// To sync after a doc change, edit only this file.

export type AgentSnippet = {
  id: string;
  /** Short name of the step or the agent. */
  label: string;
  /** Where the text goes. */
  hint: string;
  /** True for a terminal command. The page shows a prompt mark that is not copied. */
  shell?: boolean;
  /** Exact text of a fenced block in docs/agents.md. */
  text: string;
};

/** Step 1: one install line. docs/agents.md, section "Run from Git". */
export const INSTALL: AgentSnippet = {
  id: "install",
  label: "Install",
  hint: "Needs Node 20.19 or later.",
  shell: true,
  text: "DO_NOT_TRACK=1 npm install -g github:hemaaanth/openui-thermal",
};

/** Step 2: one setup line for the visitor's agent. Sections named in each label. */
export const SETUP: AgentSnippet[] = [
  {
    id: "claude",
    label: "Claude Code",
    hint: "Run once in a terminal.",
    shell: true,
    text: "claude mcp add thermal -- openui-thermal mcp",
  },
  {
    id: "cursor",
    label: "Cursor",
    hint: "Add to .cursor/mcp.json",
    text: `{
  "mcpServers": {
    "thermal": {
      "command": "openui-thermal",
      "args": ["mcp"]
    }
  }
}`,
  },
  {
    id: "codex",
    label: "Codex",
    hint: "Add to ~/.codex/config.toml",
    text: `[mcp_servers.thermal]
command = "openui-thermal"
args = ["mcp"]`,
  },
];

export const AGENT_SNIPPETS: AgentSnippet[] = [INSTALL, ...SETUP];
