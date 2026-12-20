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
import { expect, it, onTestFinished } from "vitest";
import { decodeEscpos, getSystemPrompt, renderSlip } from "../../src/index.js";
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
  expect(tools[0].description).toContain("Checklist(");
  expect(tools[0].description).toContain("Example: root = Card(");
  expect(tools[0].description?.length).toBeLessThan(getSystemPrompt().length);

  const guide = CallToolResultSchema.parse(
    await client.callTool({ name: "get_print_guide" }),
  );
  expect(status(guide)).toContain("58 mm and 80 mm");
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
  expect(status(result)).toContain(`Printed 1 copy to ${printer.uri}`);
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
  expect(status(invalid)).toMatch(/Line .*?, column .*?: error:/);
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
  expect(status(result)).toContain("Saved 3 copies");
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
  expect(status(tall)).toContain("Maximum slip height is 1 mm");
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
  expect(printer.jobs).toEqual([rendered, rendered]);
  expect(
    (await print(client, { copies: 3, dry_run: true })).isError,
  ).toBeFalsy();
});
