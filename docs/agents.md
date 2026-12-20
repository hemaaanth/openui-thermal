# Use openui-thermal from an agent

## Run from Git

Use Node.js 20.19 or later. If Git needs authentication, run `gh auth setup-git` once. `@openuidev/lang-core` runs install-time telemetry unless `DO_NOT_TRACK=1` is set, so set it for installs.

```sh
DO_NOT_TRACK=1 npm install -g github:hemaaanth/openui-thermal
openui-thermal --help
DO_NOT_TRACK=1 npx github:hemaaanth/openui-thermal --help
```

Both commands passed with `#unit-2-agent-interface` appended to the GitHub spec on Node 20.20.2 and 22.24.0 with npm 10.9.9.

For the absolute paths used in the examples below, install from a checkout.

```sh
git clone https://github.com/hemaaanth/openui-thermal.git
cd openui-thermal
DO_NOT_TRACK=1 npm ci
node dist/cli/index.js --help
```

npm builds the CLI during install. Use the absolute path to `dist/cli/index.js` in your client config. This setup was tested from a fresh clone of `unit-2-agent-interface` with `npm ci`. The package check ran `npm pack`, installed `openui-thermal-0.1.0.tgz` into a temporary npm prefix, and launched its `openui-thermal mcp` with Codex. See the [Codex transcript and PNG](proof/unit-2/README.md).

## Choose a printer

Create `~/.config/openui-thermal/config.json`. Start with an emulator on a path writable by the agent process.

```json
{
  "printer": "emulator:///tmp/slip.png",
  "width": 58
}
```

The CLI uses `--printer` first, then `OPENUI_THERMAL_PRINTER`, then this file. Select `58` or `80` for the paper width. With no target, `print` saves an emulator PNG to `slip.png` or `--out`. MCP attaches the emulator PNG and reports that no printer is configured. A dry run always returns a preview without sending bytes.

| Target     | Example or requirement                                                           |
| ---------- | -------------------------------------------------------------------------------- |
| TCP        | `tcp://printer.local:9100`                                                       |
| Linux USB  | `usb://auto` or `file:///dev/usb/lp0`. Requires a writable Linux `usblp` device. |
| CUPS       | `cups://Receipt` on macOS or Linux. Requires a queue that accepts raw ESC/POS.   |
| Emulator   | `emulator:///tmp/slip.png`. Decodes the ESC/POS bytes into a PNG.                |
| Raw file   | `file:///tmp/slip.bin`                                                           |
| Raw stdout | `stdout://` with the CLI.                                                        |

`openui-thermal printers` shows the target and available CUPS queues. `openui-thermal doctor` checks the target. On TCP, use `--connect` to opt in to a connection check.
Raw TCP confirms that the client sent bytes. It gives no confirmation that the printer printed the slip.
`OPENUI_THERMAL_MAX_HEIGHT_MM` sets the maximum slip height for the CLI and MCP.

## Claude Code

Run this from the repository directory. Claude Code may ask you to approve the project server on startup. [Claude Code MCP docs](https://code.claude.com/docs/en/mcp)

```sh
claude mcp add --scope project --transport stdio thermal --env DO_NOT_TRACK=1 -- node "$PWD/dist/cli/index.js" mcp
```

## Codex

Add to `~/.codex/config.toml`. Replace the path with the one from your checkout. [Codex MCP docs](https://developers.openai.com/codex/mcp)

```toml
[mcp_servers.thermal]
command = "node"
args = ["/path/to/openui-thermal/dist/cli/index.js", "mcp"]
env = { DO_NOT_TRACK = "1" }
```

## Cursor

Add to `.cursor/mcp.json` in a project or `~/.cursor/mcp.json` for your account. [Cursor MCP docs](https://cursor.com/guides/coding-agent-mcp)

```json
{
  "mcpServers": {
    "thermal": {
      "command": "node",
      "args": ["/path/to/openui-thermal/dist/cli/index.js", "mcp"],
      "env": { "DO_NOT_TRACK": "1" }
    }
  }
}
```

## Other stdio clients

```json
{
  "transport": "stdio",
  "command": "node",
  "args": ["/path/to/openui-thermal/dist/cli/index.js", "mcp"],
  "env": { "DO_NOT_TRACK": "1" }
}
```

For OpenClaw, choose **Stdio** in **Settings → MCP** and enter the command and arguments. [OpenClaw MCP docs](https://docs.openclaw.ai/tools/mcp)

For BB, configure the underlying Codex or Claude Code client on the machine that will print. BB's shared MCP connections accept HTTP servers.

The `get_print_guide` tool and `openui-thermal://guide` resource return the full guide. `print_openui` returns a PNG and reports the target and slip length. Render errors include any line and column reported by the renderer. A print request with errors, unknown components, or no printable content returns a preview without sending bytes.

The server caps copies at three per call. It defaults to 600 mm per slip, ten print jobs in a rolling 60 seconds, and 1500 mm of paper in the same window. Each copy counts as one job and uses its full slip height. Limits apply per server process. The operator can set `OPENUI_THERMAL_MAX_HEIGHT_MM`, `OPENUI_THERMAL_PRINTS_PER_MINUTE`, and `OPENUI_THERMAL_MAX_MM_PER_MIN` in the server environment.

## Trust model

The MCP caller controls only `source`, `width`, `dry_run`, and `copies`. The operator controls the printer target and any file path in it. `emulator://rel.png` uses a path relative to the server's working directory.

## Cron

Use absolute paths to Node and the CLI. The example reads an existing OpenUI Lang file and writes an emulator PNG every morning.

```cron
15 7 * * * DO_NOT_TRACK=1 /usr/local/bin/node /path/to/openui-thermal/dist/cli/index.js print "$HOME/morning.oui" --printer "emulator://$HOME/morning.png"
```

Use `openui-thermal prompt --width 58` to get the guide for a custom agent or job. CLI exit codes are 0 for success, 1 for slip errors, and 2 for command or transport failures.

## Verification

TCP was tested on loopback with real sockets and a byte-for-byte bitmap round trip. The MCP SDK client and the real Codex CLI used stdio. Linux USB device access and CUPS `lp` submissions used stubs only. No physical printer was used.
