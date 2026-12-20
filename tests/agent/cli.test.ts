import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, expect, it, onTestFinished } from "vitest";
import { decodeEscpos, PAPER, renderSlip } from "../../src/index.js";
import { fakePrinter, SAMPLE } from "./printer.js";

const cli = fileURLToPath(new URL("../../src/cli/index.ts", import.meta.url));
const tsx = import.meta.resolve("tsx");
let temp: string;

beforeEach(async () => {
  temp = await mkdtemp(join(tmpdir(), "openui-cli-"));
  onTestFinished(() => rm(temp, { recursive: true, force: true }));
});

async function run(
  args: string[],
  input?: string,
  printer = "",
  limits: Record<string, string> = {},
) {
  const child = spawn(process.execPath, ["--import", tsx, cli, ...args], {
    cwd: temp,
    env: {
      ...process.env,
      HOME: temp,
      USERPROFILE: temp,
      OPENUI_THERMAL_PRINTER: printer,
      ...limits,
      DO_NOT_TRACK: "1",
    },
    stdio: "pipe",
  });
  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];
  child.stdout.on("data", (chunk) => stdout.push(chunk));
  child.stderr.on("data", (chunk) => stderr.push(chunk));
  child.stdin.end(input);
  const [code] = await once(child, "close");
  return {
    code,
    stdout: Buffer.concat(stdout),
    stderr: Buffer.concat(stderr).toString("utf8"),
  };
}

it("prints a useful help message and selects the width for the prompt", async () => {
  const help = await run(["--help"]);
  expect(help.code).toBe(0);
  expect(help.stdout.toString()).toContain("print <file|->");
  const prompt = await run(["prompt", "--width", "58"]);
  expect(prompt.code).toBe(0);
  expect(prompt.stdout.toString()).toContain("58mm");
});

it("uses the config width and writes a decoded fallback PNG when no printer is configured", async () => {
  const config = join(temp, ".config", "openui-thermal");
  await mkdir(config, { recursive: true });
  await writeFile(join(config, "config.json"), '{"width":58}');
  const runResult = await run(["print", "-"], SAMPLE);
  expect(runResult.code).toBe(0);
  expect(runResult.stderr).toContain(
    "No printer configured. Saved emulator PNG to slip.png",
  );
  expect(await readFile(join(temp, "slip.png"))).toEqual(
    Buffer.from((await renderSlip(SAMPLE, { width: 58 })).png),
  );
});

it("previews a source file at the requested scale", async () => {
  await writeFile(join(temp, "sample.oui"), SAMPLE);
  const preview = await run([
    "preview",
    "sample.oui",
    "-o",
    "large.png",
    "--scale",
    "2",
    "--width",
    "58",
  ]);
  expect(preview.code).toBe(0);
  expect((await readFile(join(temp, "large.png"))).readUInt32BE(16)).toBe(
    2 * PAPER[58].dots,
  );
});

it("does not send dry-run bytes and keeps raw stdout free of status text", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const dryRun = await run(
    ["print", "-", "--dry-run", "--out", "dry.png"],
    SAMPLE,
    printer.uri,
  );
  expect(dryRun.code).toBe(0);
  expect(dryRun.stderr).toContain("Preview only");
  expect(printer.jobs).toEqual([]);
  const raw = await run(
    ["print", "-", "--printer", "stdout://", "--cut", "none", "--feed", "3"],
    SAMPLE,
    printer.uri,
  );
  expect(raw.code).toBe(0);
  expect(raw.stderr).toContain("Sent");
  expect(decodeEscpos(raw.stdout).events).toEqual([
    { type: "init" },
    { type: "feed", lines: 3 },
  ]);
});

it("exits 1 on slip errors with line and column, and writes no raw bytes", async () => {
  const result = await run(
    ["print", "-", "--printer", "stdout://"],
    "invalid source",
  );
  expect(result.code).toBe(1);
  expect(result.stderr).toMatch(/Line .*?, column .*?: error:/);
  expect(result.stdout).toHaveLength(0);
});

it("does not send error, unknown-component, or blank slips to a configured printer", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const sources = [
    "invalid source",
    'root = Card([Foo("x")])',
    "root = Card([])",
  ];
  const results = await Promise.all(
    sources.map((source) =>
      run(["print", "-", "--printer", printer.uri], source),
    ),
  );
  expect(results.map(({ code }) => code)).toEqual([1, 1, 1]);
  expect(results[1].stderr).toContain(
    "Line 1, column 14: warning: Unknown component Foo",
  );
  expect(results[2].stderr).toContain("Slip has no visible ink");
  expect(printer.connections).toBe(0);
  expect(printer.jobs).toEqual([]);
});

it("uses an explicit printer even when the current config file is broken", async () => {
  const config = join(temp, ".config", "openui-thermal");
  await mkdir(config, { recursive: true });
  await writeFile(join(config, "config.json"), "{");
  const selected = await run(["print", "-", "--printer", "stdout://"], SAMPLE);
  expect(selected.code).toBe(0);
  expect(selected.stdout).toEqual(
    Buffer.from((await renderSlip(SAMPLE)).escpos),
  );
  expect((await run(["print", "-"], SAMPLE)).stderr).toContain(
    "Cannot read printer config",
  );
});

it("applies the operator's slip height limit before sending", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const limited = await run(["print", "-"], SAMPLE, printer.uri, {
    OPENUI_THERMAL_MAX_HEIGHT_MM: "1",
  });
  expect(limited.code).toBe(1);
  expect(limited.stderr).toContain("exceeds the limit of 1 mm");
  expect(printer.connections).toBe(0);
});

it("exits 2 on transport errors and bad options", async () => {
  const printer = await fakePrinter();
  await printer.close();
  const result = await run(["print", "-", "--printer", printer.uri], SAMPLE);
  expect(result.code).toBe(2);
  expect(result.stderr).toContain("Connection refused");
  const misuse = await run(["preview", "-", "--scale", "0"], SAMPLE);
  expect(misuse.code).toBe(2);
  expect(misuse.stderr).toContain("--scale must be an integer");
  const emptyTarget = await run(["print", "-", "--printer", ""], SAMPLE);
  expect(emptyTarget.code).toBe(2);
  expect(emptyTarget.stderr).toContain("Expected a printer URI");
});

it("checks TCP syntax without connecting and sends no data with --connect", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const dryCheck = await run(["doctor", "--printer", printer.uri]);
  expect(dryCheck.code).toBe(0);
  expect(dryCheck.stdout.toString()).toContain("Use --connect");
  expect(printer.jobs).toEqual([]);

  const connected = printer.nextJob();
  const liveCheck = await run([
    "doctor",
    "--printer",
    printer.uri,
    "--connect",
  ]);
  expect(liveCheck.code).toBe(0);
  expect(liveCheck.stdout.toString()).toContain("TCP connection opened");
  await connected;
  expect(printer.jobs).toEqual([Buffer.alloc(0)]);
});
