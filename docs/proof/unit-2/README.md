# Codex emulator run

Codex CLI 0.177.4 used the installed `openui-thermal mcp` from the `openui-thermal-0.1.0.tgz` pack of commit `ff15e97d01b01d82363cd39e4fa85f5081c56f09`. The run used Node 22.24.0. The tool's stdio target was a temporary `emulator://` path. The command set Codex's per-tool approval to `approve` for this emulator-only run.

The prompt asked Codex to write a 58 mm launch checklist and call `print_openui` once with `dry_run: false`. The [transcript](codex-transcript.jsonl) records the agent's source, completed tool call, text status, and image MIME type. It omits the inline base64 image. Decoding that image and comparing it with the [saved emulator PNG](receipt.png) using `cmp` returned 0. The PNG is 384 × 284, 1-bit grayscale. SHA-256 is `b88ea7a51ad5b5d1fad10465a705ecf35bafca1324bed324af7073bf84de3733`.
