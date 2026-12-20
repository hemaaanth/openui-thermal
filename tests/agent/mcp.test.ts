import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  CallToolResultSchema,
  type CallToolResult,
} from "@modelcontextprotocol/sdk/types.js";
import { expect, it, onTestFinished, vi } from "vitest";
import { decodeEscpos, getSystemPrompt, renderSlip } from "../../src/index.js";
import { printIssues } from "../../src/cli/format.js";
import { paperBudget } from "../../src/mcp/paper-budget.js";
import { fakePrinter, SAMPLE } from "./printer.js";

const cli = fileURLToPath(new URL("../../src/cli/index.ts", import.meta.url));
const tsx = import.meta.resolve("tsx");

async function connect(printer?: string, limits: Record<string, string> = {}) {
  const cwd = await mkdtemp(join(tmpdir(), "openui-mcp-"));
  onTestFinished(() => rm(cwd, { recursive: true, force: true }));
  const client = new Client({ name: "openui-thermal-test", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", tsx, cli, "mcp"],
    cwd,
    env: {
      HOME: cwd,
      USERPROFILE: cwd,
      OPENUI_THERMAL_PRINTER: printer ?? "",
      ...limits,
      DO_NOT_TRACK: "1",
    },
  });
  onTestFinished(() => client.close());
  await client.connect(transport);
  return client;
}

async function print(client: Client, args: Record<string, unknown> = {}) {
  return CallToolResultSchema.parse(
    await client.callTool({
      name: "print_openui",
      arguments: { source: SAMPLE, ...args },
    }),
  );
}

function status(result: CallToolResult) {
  return result.content.find((item) => item.type === "text")?.text;
}

function png(result: CallToolResult) {
  const image = result.content.find((item) => item.type === "image");
  expect(image?.mimeType).toBe("image/png");
  return Buffer.from(image!.data, "base64");
}

it("lists tools with a usable component reference and serves the same full guide as a resource", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  expect(tools.map((tool) => tool.name)).toEqual([
    "print_openui",
    "get_print_guide",
  ]);
  expect(tools[0].description).toContain("Card(children:");
  for (const component of ["Text", "Checklist"]) {
    const signature = getSystemPrompt()
      .split("\n")
      .find((line) => line.startsWith(`${component}(`));
    expect(signature).toContain(" — ");
    expect(tools[0].description).toContain(signature);
  }
  expect(tools[0].description).toContain("Example: root = Card(");
  expect(tools[0].description?.length).toBeLessThan(getSystemPrompt().length);
  expect(tools[0].description).toContain("Images are skipped over MCP");
  expect(tools[0].annotations).toEqual({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  });
  expect(tools[1].annotations?.readOnlyHint).toBe(true);

  const guide = CallToolResultSchema.parse(
    await client.callTool({ name: "get_print_guide" }),
  );
  expect(status(guide)).toContain("58 mm and 80 mm");
  expect(status(guide)).toContain("Images are skipped over MCP");
  expect(status(guide)).toContain(getSystemPrompt());
  const { resources } = await client.listResources();
  expect(resources.map((resource) => resource.uri)).toEqual([
    "openui-thermal://guide",
  ]);
  const result = await client.readResource({ uri: resources[0].uri });
  expect(result.contents[0]).toMatchObject({
    mimeType: "text/plain",
    text: status(guide),
  });
});

it("returns an image on dry-run without opening a socket, then sends actual raster bytes on print", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const client = await connect(printer.uri);
  const rendered = await renderSlip(SAMPLE, { width: 58 });
  const preview = await print(client, { width: 58, dry_run: true });
  expect(preview.isError).toBeFalsy();
  expect(status(preview)).toContain("Preview only (dry run");
  expect(png(preview)).toEqual(Buffer.from(rendered.png));
  expect(printer.jobs).toEqual([]);

  const job = printer.nextJob();
  const result = await print(client, { width: 58 });
  await job;
  expect(result.isError).toBeFalsy();
  expect(status(result)).toContain(
    `Sent ${rendered.escpos.length} bytes to ${printer.uri}`,
  );
  expect(png(result)).toEqual(Buffer.from(rendered.png));
  expect(printer.jobs).toEqual([Buffer.from(rendered.escpos)]);
  expect(decodeEscpos(printer.jobs[0]).bitmap).toEqual(rendered.bitmap);
});

it("returns a preview when no helper can print and reports invalid slips", async () => {
  const client = await connect();
  const result = await print(client);
  expect(result.isError).toBeFalsy();
  expect(status(result)).toContain("No printer configured");
  expect(png(result)).toEqual(Buffer.from((await renderSlip(SAMPLE)).png));
  const invalid = await print(client, { source: "invalid source" });
  expect(invalid.isError).toBe(true);
  expect(status(invalid)).toMatch(/^Not printed: .* at line 1, column 1$/);
});

it("writes an emulator PNG only when the call is not a dry run", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openui-mcp-emulator-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "captured.png");
  const client = await connect(`emulator://${file}`);
  await print(client, { dry_run: true });
  await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });
  const result = await print(client);
  expect(status(result)).toContain("Emulator target");
  expect(await readFile(file)).toEqual(png(result));
});

it("saves every requested raw file copy in order", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openui-mcp-raw-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "slip.bin");
  const client = await connect(pathToFileURL(file).href);
  const result = await print(client, { copies: 3 });
  const bytes = (await renderSlip(SAMPLE)).escpos;
  expect(result.isError).toBeFalsy();
  expect(status(result)).toContain(
    `Sent ${bytes.length * 3} bytes to ${pathToFileURL(file).href}`,
  );
  expect(await readFile(file)).toEqual(Buffer.concat([bytes, bytes, bytes]));
});

it("rejects slips above the height cap and copies above three before sending", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const client = await connect(printer.uri, {
    OPENUI_THERMAL_MAX_HEIGHT_MM: "1",
  });
  const tall = await print(client);
  expect(tall.isError).toBe(true);
  expect(status(tall)).toMatch(
    /^Not printed: Slip height .* exceeds the limit of 1 mm\.$/,
  );
  expect(png(tall)).toEqual(
    Buffer.from((await renderSlip(SAMPLE, { maxHeightMm: 1 })).png),
  );
  const copies = await print(client, { copies: 4 });
  expect(copies.isError).toBe(true);
  expect(status(copies)).toContain("Copies must be from 1 to 3");
  expect(printer.jobs).toEqual([]);
});

it("charges each copy against the rate limit before concurrent tool calls send bytes", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const client = await connect(printer.uri, {
    OPENUI_THERMAL_PRINTS_PER_MINUTE: "3",
  });
  const results = await Promise.all([
    print(client, { copies: 2 }),
    print(client, { copies: 2 }),
  ]);
  const error = results.find((result) => result.isError);
  expect(results.filter((result) => result.isError)).toHaveLength(1);
  expect(status(error!)).toContain("Rate limit is 3 copies per minute");
  const rendered = Buffer.from((await renderSlip(SAMPLE)).escpos);
  await vi.waitFor(() => expect(printer.jobs).toHaveLength(2));
  expect(printer.jobs).toEqual([rendered, rendered]);
  expect(
    (await print(client, { copies: 3, dry_run: true })).isError,
  ).toBeFalsy();
});

it("returns a preview and sends no bytes when a slip has errors, unknown components, or no ink", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const client = await connect(printer.uri);
  const specs = [
    { source: "invalid source", issue: "Expected root" },
    { source: 'root = Card([Foo("x")])', issue: "unknown component Foo" },
    { source: "root = Card([])", issue: "Slip has no visible ink" },
  ];
  for (const { source, issue } of specs) {
    const result = await print(client, { source });
    expect(result.isError).toBe(true);
    expect(status(result)).toMatch(/^Not printed: .* at line \d+, column \d+$/);
    expect(status(result)).toContain(issue);
    expect(png(result)).toEqual(Buffer.from((await renderSlip(source)).png));
  }
  const unknown = await print(client, { source: 'root = Card([Foo("x")])' });
  expect(status(unknown)).toBe(
    "Not printed: unknown component Foo at line 1, column 14",
  );
  expect(printer.connections).toBe(0);
  expect(printer.jobs).toEqual([]);
});

it("refuses three copies of a 150-item slip within the per-slip limit", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const client = await connect(printer.uri);
  const items = Array.from({ length: 150 }, (_, index) => `Item ${index + 1}`);
  const source = `root = Card([List(${JSON.stringify(items)})])`;
  const rendered = await renderSlip(source);
  expect(rendered.heightMm).toBeLessThan(600);
  expect(rendered.heightMm * 3).toBeGreaterThan(1500);
  const rejected = await print(client, { source, copies: 3 });
  expect(rejected.isError).toBe(true);
  expect(status(rejected)).toContain("1500.0 mm left");
  expect(status(rejected)).toContain(
    "This job can never fit. Shorten the slip or request fewer copies.",
  );
  expect(status(rejected)).not.toContain("seconds");
  expect(printer.connections).toBe(0);
  expect(printer.jobs).toEqual([]);
});

it("honors an operator's height limit above the core default", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const items = Array.from({ length: 170 }, (_, index) => `Item ${index + 1}`);
  const source = `root = Card([List(${JSON.stringify(items)})])`;
  const rendered = await renderSlip(source, { maxHeightMm: 700 });
  expect(rendered.ok).toBe(true);
  expect(rendered.heightMm).toBeGreaterThan(600);

  const client = await connect(printer.uri, {
    OPENUI_THERMAL_MAX_HEIGHT_MM: "700",
  });
  const job = printer.nextJob();
  const result = await print(client, { source });
  expect(result.isError).toBeFalsy();
  expect(status(result)).toContain("Check the paper length before printing");
  await job;
  expect(printer.jobs).toEqual([Buffer.from(rendered.escpos)]);
});

it("reserves the paper budget before a concurrent burst can send bytes", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const { heightMm, escpos } = await renderSlip(SAMPLE);
  const client = await connect(printer.uri, {
    OPENUI_THERMAL_MAX_MM_PER_MIN: String(Math.ceil(2 * heightMm)),
  });
  const results = await Promise.all(
    Array.from({ length: 4 }, () => print(client, { copies: 2 })),
  );
  const refused = results.filter((result) => result.isError);
  expect(refused).toHaveLength(3);
  for (const result of refused) {
    expect(status(result)).toMatch(
      /mm left.*Enough paper budget frees in \d+ seconds/,
    );
  }
  await vi.waitFor(() => expect(printer.jobs).toHaveLength(2));
  expect(printer.connections).toBe(2);
  expect(printer.jobs).toEqual([Buffer.from(escpos), Buffer.from(escpos)]);
});

it("counts down until enough millimetres expire in the rolling window", () => {
  const reserve = paperBudget(20, 10);
  expect(reserve(6, 1, 0)).toBeUndefined();
  expect(reserve(8, 1, 5_000)).toBeUndefined();
  expect(reserve(10, 1, 10_000)).toContain(
    "Enough paper budget frees in 50 seconds",
  );
  expect(reserve(10, 1, 60_000)).toBeUndefined();
});

it("does not offer a wait time for a job that exceeds the entire copy limit", () => {
  const error = paperBudget(20, 1)(2, 2, 0);
  expect(error).toContain("This job can never fit. Request fewer copies.");
  expect(error).not.toContain("seconds");
});

it("rejects a zero-length ESC/POS job even when the bitmap has ink", async () => {
  const rendered = await renderSlip(SAMPLE);
  expect(rendered.bitmap.data.some(Boolean)).toBe(true);
  expect(
    printIssues({ ...rendered, escpos: new Uint8Array() })[0],
  ).toMatchObject({
    severity: "error",
    message: "Slip has no ESC/POS bytes.",
  });
});
