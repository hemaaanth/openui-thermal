# openui-thermal

<!-- OWNER: one or two lines in your own words go here. -->

[Try the virtual receipt printer](https://hemaaanth.github.io/openui-thermal/) (no printer, no API key)

## An urgent email, a morning checklist and a meeting brief

<p>
  <img width="32%" align="top" src="docs/slips/showcase/01-email-triage-80.png" alt="Email triage with a decision due at 14:30 and a QR code to reply">
  <img width="32%" align="top" src="docs/slips/showcase/02-morning-checklist-80.png" alt="Morning schedule and six tasks with boxes to tick by hand">
  <img width="32%" align="top" src="docs/slips/showcase/06-meeting-prep-80.png" alt="15:00 design review. Decide whether to offer Parquet alongside CSV. Bring the printed Q1 plan and a laptop with the prototype.">
</p>

The renderer draws one 1-bit bitmap per slip. Each PNG shows the exact dots the receipt printer gets.

## Try it without a printer

[Open the virtual printer](https://hemaaanth.github.io/openui-thermal/). Pick a slip on the left and edit the OpenUI Lang code on the right. On a phone, tap **Slips** to choose a slip and **Program** to edit it. Choose **58 mm** or **80 mm** and press **Print**. It runs in your browser without an API key.

Or make a checklist from a shell with Node.js 20.19 or later.

```sh
DO_NOT_TRACK=1 npm install -g github:hemaaanth/openui-thermal
printf '%s\n' 'root = Card([Heading("Before lunch"), Checklist(["Call Sam", "Send the quote"])])' > tasks.oui
openui-thermal preview tasks.oui -o tasks.png
```

Open `tasks.png`. Keep `tasks.oui` for the print commands below.

## Why openui-thermal wins Wildcard (Playing with Fire)

| Criterion | What it does | Proof |
| --- | --- | --- |
| Originality | An agent can put an OpenUI Lang checklist on receipt paper. It can use `get_print_guide` and `print_openui` over [MCP](#print-from-an-agent) or run the [CLI](#print-from-a-shell). | [Email triage, checklist and meeting brief](#an-urgent-email-a-morning-checklist-and-a-meeting-brief) |
| Real demo | Six slips printed on an 80 mm ESC/POS printer over TCP and were checked by hand. The virtual printer draws the same bitmap. | [What was tested](#what-was-tested) · The [page test](web/test/page.test.ts) checks all nineteen examples at both widths against the Node render, dot for dot. |
| Reaction | Tear off a slip. Tick the boxes with a pen. Scan a QR code. | [Open the virtual printer](https://hemaaanth.github.io/openui-thermal/) and press **Print**. No API key needed. |
| OpenUI in the loop | The model answers in OpenUI Lang 1.3.0. The [parser](src/core/program.ts) uses [`@openuidev/lang-core` 1.3.0](package.json). | [The library](src/core/library.ts) uses `defineComponent` and `createLibrary` for [20 printable components](#the-slip-language). `generateSystemPrompt` builds the model's instructions from that library. |

The [default MCP limits](#print-from-an-agent) are 600 mm per slip, 10 copies per minute and 1,500 mm per minute. The [small labels](docs/slips/label-specimen-80.png) use an embedded 11×22 Terminus font with two-dot strokes, checked on 80 mm paper.

## Print from an agent

The MCP server gives your agent two tools. `get_print_guide` returns the component guide and supported paper widths. `print_openui` renders and prints a slip. If you leave the printer unset, the server reports “No printer configured” and attaches a PNG preview decoded from the printer bytes.

After the [global install](#try-it-without-a-printer), make sure your client can find `openui-thermal` on its `PATH`.

**Claude Code** · Run in your project directory.

```sh
claude mcp add thermal -- openui-thermal mcp
```

**Codex** · Add this to `~/.codex/config.toml`.

```toml
[mcp_servers.thermal]
command = "openui-thermal"
args = ["mcp"]
```

**Cursor** · Add this server to `.cursor/mcp.json`.

```json
{
  "mcpServers": {
    "thermal": {
      "command": "openui-thermal",
      "args": ["mcp"]
    }
  }
}
```

Try asking your agent for a preview.

> Use `print_openui` with `dry_run: true` to preview a checklist for calling Sam and sending the quote before lunch.

The agent writes an OpenUI Lang program in `source`. Optional inputs are `width` (58 or 80), `dry_run` (preview without sending bytes) and `copies` (1 to 3, default 1). A successful call returns a text status and a PNG.

To print on paper, save this as `~/.config/openui-thermal/config.json`. Replace the example address with your [printer URI](#print-from-a-shell) and restart the server.

```json
{ "printer": "tcp://192.168.1.50:9100", "width": 80 }
```

| Limit | Default | Server setting |
| --- | --- | --- |
| Slip height | 600 mm | `OPENUI_THERMAL_MAX_HEIGHT_MM` |
| Copies per call | 3 maximum | Fixed |
| Copies per minute | 10 | `OPENUI_THERMAL_PRINTS_PER_MINUTE` |
| Paper per minute | 1,500 mm | `OPENUI_THERMAL_MAX_MM_PER_MIN` |

Each MCP server process counts copies and their full slip heights over a rolling 60 seconds. The CLI shares the height setting. You can raise or lower the cap within the 2,048 mm hard limit. See [agent setup](docs/agents.md) and [a recorded Codex tool call](docs/proof/unit-2/README.md).

## Print from a shell

The first command sends the job to the emulator. The second previews a network job without connecting. To print on paper, replace the address and remove `--dry-run`.

```sh
openui-thermal print tasks.oui --printer emulator://paper.png
openui-thermal print tasks.oui --printer tcp://192.168.1.50:9100 --dry-run
```

| Printer URI | Destination |
| --- | --- |
| `tcp://192.168.1.50:9100` | Raw ESC/POS over TCP |
| `usb://auto` | Lowest-numbered Linux `usblp` device. Requires write access. |
| `file:///dev/usb/lp0` | A specific Linux `usblp` device |
| `cups://Receipt` | A CUPS queue that accepts raw ESC/POS |
| `emulator://paper.png` | PNG decoded from the printer bytes |
| `stdout://` | Raw printer bytes on standard output, CLI only |

The CLI checks `--printer`, then `OPENUI_THERMAL_PRINTER`, then `~/.config/openui-thermal/config.json`. Without a target it saves `slip.png`. Use `--width 58` for narrow paper. Exit codes are `0` for success, `1` for slip errors and `2` for command or transport failures.

## Use it as a library

Install locally with `DO_NOT_TRACK=1 npm install github:hemaaanth/openui-thermal`. For your own model, use `prompt` as its system message and pass its answer as `source`.

```ts
import { writeFile } from "node:fs/promises"
import { getSystemPrompt, renderSlip } from "openui-thermal"

const width = 80
const prompt = getSystemPrompt({ width })
const source = 'root = Card([Heading("Before lunch"), Checklist(["Call Sam", "Send the quote"])])'
const { ok, issues, png, escpos } = await renderSlip(source, { width })
if (!ok) throw new Error(JSON.stringify(issues))
await writeFile("tasks.png", png)
await writeFile("tasks.bin", escpos)
```

Failed renders keep a preview and return zero printer bytes. See [the core API](docs/core.md) for bitmap packing, image loading, feed lines and cuts.

## The slip language

An `.oui` file is plain text. Start with `root`. Each name in the card can refer to a component defined later.

<table>
<tr><td valign="top">
<pre>root = Card([tag, title, alert, stats, trend, rule, link])
tag = Badge("SERVICE ALERT")
title = Heading("Checkout latency")
alert = Callout("critical", "Above 800 ms",
  "Inspect payment requests before the next release.")
stats = Stats([Stat("P95 / NOW", "921 ms"),
  Stat("15 MIN AGO", "318 ms")])
trend = Sparkline([318,296,313,415,409,389,605,663,865,804,920,921])
rule = Divider("RUNBOOK", "double")
link = QR("https://example.org/checkout", "Open checkout runbook")</pre>
</td><td valign="top">
<img width="220" src="docs/slips/alert-80.png" alt="Checkout latency alert with a sparkline and a QR code for the runbook">
</td></tr>
</table>

| Components | Names |
| --- | --- |
| Layout | `Card`, `Stack`, `Row`, `Divider` |
| Text and alerts | `Heading`, `Text`, `Badge`, `Callout` |
| Lists and records | `KeyValue`, `List`, `Checklist`, `Table`, `Timeline` |
| Numbers | `Stat`, `Stats`, `Chart`, `Sparkline`, `Progress` |
| Codes and images | `QR`, `Image` |

[Browse nineteen example programs](examples/showcase/). The pull request review uses `Col` for its file table. The incident slip shows latency with a `Sparkline`. The standup slip uses a `Progress` bar for sprint points.

Small labels use an 11×22 Terminus font with solid two-dot strokes. [See the 80 mm specimen](docs/slips/label-specimen-80.png).

## What was tested

| Check | Result |
| --- | --- |
| 80 mm ESC/POS receipt printer over TCP through a Raspberry Pi socket bridge | Six slips printed and cut cleanly. The batch included an email triage slip, a morning checklist, an alert, two gate-change slips and a label specimen. Text was crisp, with no gaps between raster bands. Borders and rules were sharp. The alert and gate-change QR codes scanned. The 11×22 labels were dark and easy to read. |
| 58 mm, 384 dots | Slips rendered at 384 dots across and were checked on virtual paper. The PNGs matched the golden files byte for byte. |
| Linux USB | Tests checked device path parsing. Stubbed directory and file operations sent `usb://auto` output to a temporary file. |
| CUPS | A stand-in for `lp` checked raw queue arguments, bytes and error handling. |
| Agent tools | On `main`, the MCP SDK client listed both tools, requested a dry run and verified that the server blocked invalid slips. [One Codex CLI run](docs/proof/unit-2/README.md) used the emulator at `ff15e97`. |
| Live virtual printer | In an independent Chromium review, the printer sat at the exact center of the page at window widths from 1180 to 1920 px and did not move while slips printed (0 px). Broken share links are refused with a reason. The page makes only same-origin requests, and its fonts ship from the repo. |
| Automated tests | `npm test` passes 246 of 246 tests on Node 20 and 22. |
| Pixel equality | In an independent check, the PNG, decoded ESC/POS and bitmap matched dot for dot in 24 of 24 cases (4 basic examples × 2 widths × 3 cut modes). For all nineteen examples at 58 mm and 80 mm, the [page test](web/test/page.test.ts) compares the ink pixels drawn by the virtual printer with the Node bitmap dot for dot. |

## Printer requirements

- Use an ESC/POS printer that supports `GS v 0` raster graphics at 203 dpi. The printable width must be 384 dots for 58 mm paper or 576 dots for 80 mm.
- The renderer draws text as raster dots from embedded fonts. Every compatible printer receives the same letter shapes.
- The fonts include Latin, Greek and Cyrillic glyphs in the U+0020 to U+04FF range.
- For images, the MCP server prints the alternative text.

## Install notes

Use Node.js 20.19 or later and Git. The package installs from GitHub and is not published on npm. To run the CLI without a global install, use `DO_NOT_TRACK=1 npx github:hemaaanth/openui-thermal --help`.

For a local checkout, run `DO_NOT_TRACK=1 npm ci` in the repository root. Set the MCP command to `node` and its arguments to `["/path/to/openui-thermal/dist/cli/index.js", "mcp"]` with your absolute path.

The `@openuidev/lang-core` install script sends a pseudonymous install event by default. The install commands above set `DO_NOT_TRACK=1` to disable it. This library sends no runtime telemetry.

## Built with

OpenUI Lang 1.3.0 via `@openuidev/lang-core` (`createLibrary`, `generateSystemPrompt`, `createParser`), Terminus ([SIL OFL 1.1](NOTICE)), `fflate` and `qrcode-generator`. Built for the OpenUI "Burn The Chat" hackathon, Wildcard track.

## License

[MIT](LICENSE)
