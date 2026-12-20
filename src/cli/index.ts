#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";
import {
  bitmapToPng,
  decodeEscpos,
  DEFAULT_MAX_HEIGHT_MM,
  getSystemPrompt,
  renderSlip,
  type PaperWidth,
} from "../index.js";
import {
  readPrinterConfig,
  readPrinterLimit,
  selectPrinter,
  type PrinterConfig,
} from "../transports/config.js";
import {
  checkPrinter,
  listPrinterQueues,
  sendToPrinter,
} from "../transports/index.js";
import { parsePrinterTarget } from "../transports/target.js";
import { formatIssue, printIssues } from "./format.js";

const help = `Usage:
  openui-thermal print <file|-> [--printer <uri>] [--width 58|80]
      [--cut full|partial|none] [--feed 0-255] [--dry-run] [-o <png>]
  openui-thermal preview <file|-> [-o <png>] [--width 58|80] [--scale <integer>]
  openui-thermal prompt [--width 58|80]
  openui-thermal printers [--printer <uri>]
  openui-thermal doctor [--printer <uri>] [--connect]
  openui-thermal mcp

Use - to read OpenUI Lang from stdin. Preview and dry-run default to slip.png.
With no configured printer, print saves an emulator PNG to slip.png or --out.
Printer order: --printer, OPENUI_THERMAL_PRINTER, ~/.config/openui-thermal/config.json.
Targets: tcp://host:9100, usb://auto, file:///dev/usb/lp0, cups://queue,
         emulator://slip.png, stdout://, file:///absolute/path.bin.
Exit codes: 0 success, 1 slip errors, 2 command or transport failure.
`;

const options = {
  printer: { type: "string" },
  width: { type: "string" },
  cut: { type: "string" },
  feed: { type: "string" },
  "dry-run": { type: "boolean" },
  out: { type: "string", short: "o" },
  scale: { type: "string" },
  connect: { type: "boolean" },
} as const;

const commandOptions = {
  print: ["printer", "width", "cut", "feed", "dry-run", "out"],
  preview: ["out", "width", "scale"],
  prompt: ["width"],
  mcp: [],
  printers: ["printer"],
  doctor: ["printer", "connect"],
} as const;

function parseWidth(raw?: string): PaperWidth | undefined {
  if (raw === undefined) return undefined;
  if (raw === "58") return 58;
  if (raw === "80") return 80;
  throw new Error("--width must be 58 or 80.");
}

function parseInteger(
  raw: string | undefined,
  flag: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
) {
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (
    !/^\d+$/.test(raw) ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    const range =
      max === Number.MAX_SAFE_INTEGER
        ? `at least ${min}`
        : `from ${min} to ${max}`;
    throw new Error(`${flag} must be an integer ${range}.`);
  }
  return value;
}

async function run(): Promise<number> {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h") {
    process.stdout.write(help);
    return 0;
  }
  if (!Object.hasOwn(commandOptions, command))
    throw new Error(`Unknown command ${command}. See --help.`);

  const { values, positionals } = parseArgs({
    args,
    options: { ...options, help: { type: "boolean", short: "h" } },
    allowPositionals: true,
  });
  if (values.help) {
    process.stdout.write(help);
    return 0;
  }
  const allowed: readonly string[] =
    commandOptions[command as keyof typeof commandOptions];
  for (const option of Object.keys(values)) {
    if (!allowed.includes(option))
      throw new Error(`--${option} is unavailable for ${command}. See --help.`);
  }
  const takesSource = command === "print" || command === "preview";
  if (positionals.length !== (takesSource ? 1 : 0)) {
    throw new Error(
      takesSource
        ? `${command} needs one file or - for stdin.`
        : `${command} takes no positional arguments.`,
    );
  }
  if (command === "mcp") {
    const { startMcp } = await import("../mcp/index.js");
    await startMcp();
    return 0;
  }

  const config = await readPrinterConfig().catch<PrinterConfig>((error) => {
    if (values.printer === undefined) throw error;
    return {};
  });
  const width = parseWidth(values.width) ?? config.width;
  if (command === "prompt") {
    console.log(getSystemPrompt({ width }));
    return 0;
  }

  const target = selectPrinter(values.printer, config);
  if (command === "printers") {
    console.log(
      target !== undefined
        ? `Configured target: ${target}`
        : "No printer configured. Print will save an emulator PNG.",
    );
    try {
      const queues = await listPrinterQueues();
      console.log(
        queues.length
          ? `CUPS queues:\n${queues.map((queue) => `  ${queue}`).join("\n")}`
          : "No CUPS queues found.",
      );
    } catch (error) {
      console.error(`CUPS queues unavailable: ${(error as Error).message}`);
    }
    return 0;
  }
  if (command === "doctor") {
    console.log(
      target !== undefined
        ? `${target} — ${await checkPrinter(target, values.connect)}`
        : "No printer configured. Print will save an emulator PNG.",
    );
    return 0;
  }

  const cut = values.cut;
  if (
    cut !== undefined &&
    cut !== "full" &&
    cut !== "partial" &&
    cut !== "none"
  ) {
    throw new Error("--cut must be full, partial, or none.");
  }
  const feedLines = parseInteger(values.feed, "--feed", 0, 255);
  const scale = parseInteger(values.scale, "--scale", 1);
  const file = positionals[0];
  const source =
    file === "-" ? await text(process.stdin) : await readFile(file, "utf8");
  const maxHeightMm = readPrinterLimit(
    "OPENUI_THERMAL_MAX_HEIGHT_MM",
    DEFAULT_MAX_HEIGHT_MM,
  );
  const result = await renderSlip(source, {
    width,
    cut,
    feedLines,
    maxHeightMm,
  });
  const previewOnly = command === "preview" || values["dry-run"];
  const blockingIssues = previewOnly ? [] : printIssues(result);
  for (const issue of result.issues) console.error(formatIssue(issue));
  for (const issue of blockingIssues) {
    if (!result.issues.includes(issue)) console.error(formatIssue(issue));
  }
  if (!result.ok || blockingIssues.length > 0) return 1;

  const out = values.out ?? "slip.png";
  const length = `${result.heightMm.toFixed(1)} mm`;
  if (previewOnly) {
    await writeFile(
      out,
      scale === undefined ? result.png : bitmapToPng(result.bitmap, { scale }),
    );
    console.error(`Preview only (${length}). Saved PNG to ${out}.`);
    return 0;
  }
  if (target === undefined) {
    await writeFile(out, bitmapToPng(decodeEscpos(result.escpos).bitmap));
    console.error(
      `No printer configured. Saved emulator PNG to ${out} (${length}).`,
    );
    return 0;
  }

  const printer = parsePrinterTarget(target);
  if (values.out !== undefined) await writeFile(out, result.png);
  const { bytesSent } = await sendToPrinter(target, result.escpos);
  console.error(
    printer.kind === "emulator"
      ? `Preview only (${length}). Saved emulator PNG to ${printer.path}.`
      : `Sent ${bytesSent} bytes to ${target} (${length}).`,
  );
  return 0;
}

try {
  process.env.DO_NOT_TRACK = "1";
  process.exitCode = await run();
} catch (error) {
  console.error(`openui-thermal: ${(error as Error).message}`);
  process.exitCode = 2;
}
