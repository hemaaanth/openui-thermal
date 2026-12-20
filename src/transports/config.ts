import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PaperWidth } from "../index.js";

export interface PrinterConfig {
  printer?: string;
  width?: PaperWidth;
}

export async function readPrinterConfig(
  path = join(homedir(), ".config", "openui-thermal", "config.json"),
): Promise<PrinterConfig> {
  try {
    const config = JSON.parse(await readFile(path, "utf8"));
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      throw new Error("Expected a JSON object.");
    }
    const { printer, width } = config;
    if (
      printer !== undefined &&
      (typeof printer !== "string" || !printer.trim())
    ) {
      throw new Error("printer must be a URI string.");
    }
    if (width !== undefined && width !== 58 && width !== 80) {
      throw new Error("width must be 58 or 80.");
    }
    return { printer, width };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(
      `Cannot read printer config ${path}: ${(error as Error).message}`,
      { cause: error },
    );
  }
}

export function selectPrinter(
  explicit: string | undefined,
  config: PrinterConfig,
  env = process.env,
): string | undefined {
  return explicit ?? (env.OPENUI_THERMAL_PRINTER || config.printer);
}

export function readPrinterLimit(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}
