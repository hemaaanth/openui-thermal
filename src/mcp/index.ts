import { readFile } from "node:fs/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  bitmapToPng,
  decodeEscpos,
  DEFAULT_MAX_HEIGHT_MM,
  getSystemPrompt,
  renderSlip,
  type SlipIssue,
} from "../index.js";
import { printIssues } from "../cli/format.js";
import {
  readPrinterConfig,
  readPrinterLimit,
  selectPrinter,
} from "../transports/config.js";
import { sendToPrinter } from "../transports/index.js";
import { parsePrinterTarget } from "../transports/target.js";
import { paperBudget } from "./paper-budget.js";

const MAX_COPIES = 3;
const IMAGE_GUIDANCE =
  "Images are skipped over MCP. Image components render their alternative text.";

function toolDescription(guide: string): string {
  const sections = guide.split("\n## ");
  const signatures = sections
    .find((section) => section.startsWith("Component Signatures\n"))
    ?.split("\n")
    .filter((line) => /^[A-Z]\w*\(/.test(line));
  const example = sections
    .find((section) => section.startsWith("Examples\n"))
    ?.split("\n")
    .find((line) => line.startsWith("root = "));

  return [
    "Print a high-priority, glanceable slip when the person wants it on paper. Use dry_run for a preview.",
    "Write a static OpenUI Lang 1.3.0 program with one assignment per line. Start with root = Card([...]). Use positional arguments and short, plain text.",
    IMAGE_GUIDANCE,
    ...(signatures ?? []),
    example ? `Example: ${example}` : "",
    "Call get_print_guide for the full guide.",
  ]
    .filter(Boolean)
    .join("\n");
}

function previewImage(png: Uint8Array) {
  return {
    type: "image",
    mimeType: "image/png",
    data: Buffer.from(png).toString("base64"),
  } as const;
}

function failure(text: string, png?: Uint8Array): CallToolResult {
  return {
    isError: true,
    content: [{ type: "text", text }, ...(png ? [previewImage(png)] : [])],
  };
}

function describeIssue(issue: SlipIssue, blocked: boolean): string {
  const prefix = blocked ? "Not printed" : issue.severity;
  const message = blocked
    ? issue.message.replace(/^Unknown component /, "unknown component ")
    : issue.message;
  if (issue.line === undefined) return `${prefix}: ${message}`;
  const column = issue.column === undefined ? "" : `, column ${issue.column}`;
  return `${prefix}: ${message.replace(/\.$/, "")} at line ${issue.line}${column}`;
}

export async function startMcp(): Promise<void> {
  const config = await readPrinterConfig();
  const target = selectPrinter(undefined, config);
  const maxHeightMm = readPrinterLimit(
    "OPENUI_THERMAL_MAX_HEIGHT_MM",
    DEFAULT_MAX_HEIGHT_MM,
  );
  const printsPerMinute = readPrinterLimit(
    "OPENUI_THERMAL_PRINTS_PER_MINUTE",
    10,
  );
  const reserve = paperBudget(
    readPrinterLimit("OPENUI_THERMAL_MAX_MM_PER_MIN", 1500),
    printsPerMinute,
  );
  const guide = `Supported paper widths: 58 mm and 80 mm.\n${IMAGE_GUIDANCE}\n\n${getSystemPrompt({ width: config.width })}`;
  const { version } = JSON.parse(
    await readFile(new URL("../../package.json", import.meta.url), "utf8"),
  );
  const server = new McpServer({ name: "openui-thermal", version });

  server.registerTool(
    "print_openui",
    {
      description: toolDescription(guide),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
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
      const result = await renderSlip(source, {
        width: width ?? config.width,
        maxHeightMm,
      });
      const blockingIssues = dry_run ? [] : printIssues(result);
      const issues = [...new Set([...result.issues, ...blockingIssues])].map(
        (issue) => describeIssue(issue, blockingIssues.includes(issue)),
      );
      if (!result.ok || blockingIssues.length > 0) {
        return failure(issues.join("\n"), result.png);
      }
      const length = `${result.heightMm.toFixed(1)} mm`;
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
          const budgetError = reserve(result.heightMm, copies);
          if (budgetError) return failure(budgetError, result.png);

          if (printer.kind === "emulator") {
            // All copies produce the same file.
            await sendToPrinter(target, result.escpos);
            status = `Preview only (${length}). Emulator target: ${target}.`;
          } else if (printer.kind === "file") {
            const jobs = Buffer.concat(
              Array.from({ length: copies }, () => result.escpos),
            );
            const { bytesSent } = await sendToPrinter(target, jobs);
            status = `Sent ${bytesSent} bytes to ${target} (${length} per copy).`;
          } else {
            let totalBytes = 0;
            for (; sent < copies; sent++) {
              const { bytesSent } = await sendToPrinter(target, result.escpos);
              totalBytes += bytesSent;
            }
            status = `Sent ${totalBytes} bytes to ${target} (${length} per copy).`;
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
          previewImage(png),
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
