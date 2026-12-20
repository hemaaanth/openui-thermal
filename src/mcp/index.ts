import { readFile } from "node:fs/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  bitmapToPng,
  decodeEscpos,
  getSystemPrompt,
  renderSlip,
} from "../index.js";
import { formatIssue } from "../cli/format.js";
import { readPrinterConfig, selectPrinter } from "../transports/config.js";
import { sendToPrinter } from "../transports/index.js";
import { parsePrinterTarget } from "../transports/target.js";

const WINDOW_MS = 60_000;
const MAX_COPIES = 3;

function limit(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}

function toolDescription(guide: string): string {
  const sections = guide.split("\n## ");
  const signatures = sections
    .find((section) => section.startsWith("Component Signatures\n"))
    ?.split("\n")
    .filter((line) => /^[A-Z]\w*\(/.test(line))
    .map((line) => line.split(" — ")[0]);
  const example = sections
    .find((section) => section.startsWith("Examples\n"))
    ?.split("\n")
    .find((line) => line.startsWith("root = "));

  return [
    "Print a high-priority, glanceable slip when the person wants it on paper. Use dry_run for a preview.",
    "Write a static OpenUI Lang 1.3.0 program with one assignment per line. Start with root = Card([...]). Use positional arguments and short, plain text.",
    ...(signatures ?? []),
    example ? `Example: ${example}` : "",
    "Call get_print_guide for the full guide.",
  ]
    .filter(Boolean)
    .join("\n");
}

function failure(text: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text }] };
}

export async function startMcp(): Promise<void> {
  const config = await readPrinterConfig();
  const target = selectPrinter(undefined, config);
  const maxHeight = limit("OPENUI_THERMAL_MAX_HEIGHT_MM", 600);
  const printsPerMinute = limit("OPENUI_THERMAL_PRINTS_PER_MINUTE", 10);
  const guide = `Supported paper widths: 58 mm and 80 mm.\n\n${getSystemPrompt({ width: config.width })}`;
  const { version } = JSON.parse(
    await readFile(new URL("../../package.json", import.meta.url), "utf8"),
  );
  const server = new McpServer({ name: "openui-thermal", version });

  let recentPrints: number[] = [];
  server.registerTool(
    "print_openui",
    {
      description: toolDescription(guide),
      inputSchema: z.object({
        source: z.string().describe("OpenUI Lang source program"),
        width: z
          .union([z.literal(58), z.literal(80)])
          .optional()
          .describe("Paper width in mm"),
        dry_run: z
          .boolean()
          .optional()
          .describe("Return a PNG without sending printer bytes"),
        copies: z
          .number()
          .int()
          .min(1, "Copies must be from 1 to 3")
          .max(MAX_COPIES, "Copies must be from 1 to 3")
          .optional()
          .describe("Number of copies from 1 to 3 (default 1)"),
      }),
    },
    async ({ source, width, dry_run, copies = 1 }): Promise<CallToolResult> => {
      const result = await renderSlip(source, { width: width ?? config.width });
      const issues = result.issues.map(formatIssue);
      if (!result.ok) return failure(issues.join("\n"));
      const length = `${result.heightMm.toFixed(1)} mm`;
      if (result.heightMm > maxHeight) {
        return failure(
          `Slip is ${length}. Maximum slip height is ${maxHeight} mm. Shorten the slip and retry.`,
        );
      }

      let status: string;
      let png = result.png;
      let sent = 0;
      try {
        if (dry_run) {
          status = `Preview only (dry run, ${length}). Target: ${target ?? "none"}.`;
        } else if (!target) {
          png = bitmapToPng(decodeEscpos(result.escpos).bitmap);
          status = `Preview only (${length}). No printer configured. Emulator PNG attached.`;
        } else {
          const printer = parsePrinterTarget(target);
          if (printer.kind === "stdout")
            return failure(
              "Target stdout:// is reserved for the CLI because MCP uses stdout for its protocol.",
            );
          const now = performance.now();
          recentPrints = recentPrints.filter((time) => now - time < WINDOW_MS);
          if (recentPrints.length + copies > printsPerMinute) {
            return failure(
              `Rate limit is ${printsPerMinute} copies per minute. Wait and retry or request fewer copies.`,
            );
          }
          for (let i = 0; i < copies; i++) recentPrints.push(now);

          if (printer.kind === "emulator") {
            // All copies produce the same file.
            await sendToPrinter(target, result.escpos);
            status = `Preview only (${length}). Emulator target: ${target}.`;
          } else if (printer.kind === "file") {
            const jobs = Buffer.concat(
              Array.from({ length: copies }, () => result.escpos),
            );
            await sendToPrinter(target, jobs);
            status = `Saved ${copies} ${copies === 1 ? "copy" : "copies"} to ${target} (${length} per copy).`;
          } else {
            for (; sent < copies; sent++)
              await sendToPrinter(target, result.escpos);
            status = `Printed ${copies} ${copies === 1 ? "copy" : "copies"} to ${target} (${length} per copy).`;
          }
        }
      } catch (error) {
        const completed =
          sent > 0 ? `${sent} of ${copies} copies sent before the error. ` : "";
        return failure(`${completed}${(error as Error).message}`);
      }

      return {
        content: [
          { type: "text", text: [status, ...issues].join("\n") },
          {
            type: "image",
            mimeType: "image/png",
            data: Buffer.from(png).toString("base64"),
          },
        ],
      };
    },
  );

  server.registerTool(
    "get_print_guide",
    {
      description:
        "Get the full OpenUI Lang print guide and supported paper widths.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => ({ content: [{ type: "text", text: guide }] }),
  );

  server.registerResource(
    "print-guide",
    "openui-thermal://guide",
    {
      description: "OpenUI Lang print guide",
      mimeType: "text/plain",
    },
    (uri) => ({
      contents: [{ uri: uri.href, text: guide, mimeType: "text/plain" }],
    }),
  );

  await server.connect(new StdioServerTransport());
}
