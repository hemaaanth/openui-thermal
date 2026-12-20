import { ChildProcess } from "node:child_process";
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { bitmapToPng, decodeEscpos, renderSlip } from "../../src/index.js";
import {
  readPrinterConfig,
  selectPrinter,
} from "../../src/transports/config.js";
import {
  checkPrinter,
  sendToPrinter,
  type TransportOptions,
} from "../../src/transports/index.js";
import { parsePrinterTarget } from "../../src/transports/target.js";
import { fakePrinter, SAMPLE } from "./printer.js";

vi.mock("node:fs/promises", { spy: true });
afterEach(() => vi.restoreAllMocks());

async function tempDirectory() {
  const directory = await fs.mkdtemp(join(tmpdir(), "openui-transports-"));
  onTestFinished(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

it("sends the complete raster in a single TCP job and decodes to the rendered bitmap", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const rendered = await renderSlip(
    `root = Card([${Array(80).fill('Text("Test receipt")').join(", ")}])`,
  );
  expect(rendered.ok).toBe(true);
  expect(rendered.escpos.length).toBeGreaterThan(16 * 1024);
  const received = printer.nextJob();

  await expect(sendToPrinter(printer.uri, rendered.escpos)).resolves.toEqual({
    bytesSent: rendered.escpos.length,
    target: printer.uri,
  });
  await received;
  expect(printer.jobs).toHaveLength(1);
  expect(printer.jobs[0]).toEqual(Buffer.from(rendered.escpos));
  expect(decodeEscpos(printer.jobs[0]).bitmap).toEqual(rendered.bitmap);
});

it("reports a refused connection", async () => {
  const printer = await fakePrinter();
  await printer.close();
  await expect(sendToPrinter(printer.uri, new Uint8Array([1]))).rejects.toThrow(
    "Connection refused",
  );
});

it("reports a connect timeout even if the socket never reports connect or error", async () => {
  vi.spyOn(Socket.prototype, "connect").mockImplementation(function (
    this: Socket,
  ) {
    return this;
  });
  await expect(
    sendToPrinter("tcp://127.0.0.1:9100", new Uint8Array([1]), {
      timeoutMs: 15,
    }),
  ).rejects.toThrow("Connection timed out after 15 ms");
});

it("reports a DNS failure clearly", async () => {
  vi.spyOn(Socket.prototype, "connect").mockImplementation(function (
    this: Socket,
  ) {
    queueMicrotask(() =>
      this.emit(
        "error",
        Object.assign(new Error("not found"), { code: "ENOTFOUND" }),
      ),
    );
    return this;
  });
  await expect(
    sendToPrinter("tcp://printer.test:9100", new Uint8Array([1])),
  ).rejects.toThrow("DNS lookup failed");
});

it.each([
  "tcp://:9100",
  "tcp://host",
  "tcp://host:0",
  "tcp://host:65536",
  "tcp://user@host:9100",
  "tcp://host:9100?query",
  "tcp://host:9100/path",
  "tcp://[bad]:9100",
  "tcp://host:9100\n",
  "usb://lp0",
  "cups://-p",
  "cups://shop%2fother",
  "cups://shop%0Aother",
  "emulator://slip.bin",
  "emulator://slip.png#fragment",
  "stdout://extra",
  "file://remote/slip.bin",
  "file:///tmp/%00",
  "https://host:9100",
])("rejects an invalid target %j", (uri) => {
  expect(() => parsePrinterTarget(uri)).toThrow();
});

it("validates IPv6, preserves queue case and decodes paths", () => {
  expect(parsePrinterTarget("tcp://[::1]:9100")).toEqual({
    kind: "tcp",
    host: "::1",
    port: 9100,
  });
  expect(parsePrinterTarget("cups://Front_Desk.2")).toEqual({
    kind: "cups",
    queue: "Front_Desk.2",
  });
  expect(parsePrinterTarget("emulator://slip%20one.png")).toEqual({
    kind: "emulator",
    path: "slip one.png",
  });
  expect(parsePrinterTarget("file:///dev/usb/lp2")).toEqual({
    kind: "usb",
    path: "/dev/usb/lp2",
  });
  expect(() => parsePrinterTarget("tcp://a_b:9100")).toThrow(
    "Invalid TCP host: a_b.",
  );
});

it("chooses explicit, environment, then config, and returns no target when unset", async () => {
  const path = join(await tempDirectory(), "config.json");
  await fs.writeFile(path, '{"printer":"cups://Office","width":58}');
  const config = await readPrinterConfig(path);
  expect(config.width).toBe(58);
  const env = { OPENUI_THERMAL_PRINTER: "stdout://" };
  expect(selectPrinter("usb://auto", config, env)).toBe("usb://auto");
  expect(selectPrinter(undefined, config, env)).toBe("stdout://");
  expect(selectPrinter(undefined, config, {})).toBe("cups://Office");
  expect(
    selectPrinter(undefined, await readPrinterConfig(path + ".absent"), {}),
  ).toBeUndefined();
  await fs.writeFile(path, '{"width":70}');
  await expect(readPrinterConfig(path)).rejects.toThrow(
    "width must be 58 or 80",
  );
});

it("writes the emulator PNG from decoded printer bytes", async () => {
  const path = join(await tempDirectory(), "slip.png");
  const rendered = await renderSlip(SAMPLE, { width: 58 });
  await sendToPrinter(`emulator://${path}`, rendered.escpos);
  const decodedPng = bitmapToPng(decodeEscpos(rendered.escpos).bitmap);
  expect(await fs.readFile(path)).toEqual(Buffer.from(decodedPng));
  expect(decodedPng).toEqual(rendered.png);
});

it("writes raw files and streams stdout without closing it", async () => {
  const bytes = Buffer.alloc(30_000, 123);
  const path = join(await tempDirectory(), "slip.bin");
  const written: Buffer[] = [];
  const stdout = new Writable({
    highWaterMark: 4096,
    write(chunk, _encoding, callback) {
      written.push(chunk);
      setImmediate(callback);
    },
  });
  await sendToPrinter(pathToFileURL(path).href, bytes);
  await sendToPrinter("stdout://", bytes, { stdout });
  expect(await fs.readFile(path)).toEqual(bytes);
  expect(Buffer.concat(written)).toEqual(bytes);
  expect(stdout.writableEnded).toBe(false);
});

it("rejects a zero-length job before opening any transport", async () => {
  const printer = await fakePrinter();
  onTestFinished(printer.close);
  const dir = await tempDirectory();
  const raw = join(dir, "empty.bin");
  const preview = join(dir, "empty.png");
  const readdir = vi.spyOn(fs, "readdir").mockResolvedValue([]);
  const { spawnLp } = stubLp();
  const write = vi.fn();
  const stdout = new Writable({ write });
  for (const uri of [
    printer.uri,
    "usb://auto",
    "cups://Desk",
    "stdout://",
    pathToFileURL(raw).href,
    `emulator://${preview}`,
  ]) {
    await expect(
      sendToPrinter(uri, new Uint8Array(), { spawn: spawnLp, stdout }),
    ).rejects.toThrow("Cannot send an empty ESC/POS job.");
  }
  expect(printer.connections).toBe(0);
  expect(readdir).not.toHaveBeenCalled();
  expect(spawnLp).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  await expect(fs.stat(raw)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(fs.stat(preview)).rejects.toMatchObject({ code: "ENOENT" });
});

it("doctor accepts a new output file and flags a directory without writing", async () => {
  const dir = await tempDirectory();
  const file = join(dir, "slip.bin");
  await expect(checkPrinter(pathToFileURL(file).href)).resolves.toContain(
    "writable",
  );
  await expect(checkPrinter(pathToFileURL(dir).href)).rejects.toThrow(
    "points to a directory",
  );
  await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
});

it.skipIf(process.platform !== "linux")(
  "writes usb://auto to the first numeric usblp device using stubs",
  async () => {
    const stub = join(await tempDirectory(), "lp2");
    await fs.writeFile(stub, "");
    const stubHandle = await fs.open(stub, "w");
    const readDevices = vi
      .spyOn(fs, "readdir")
      .mockResolvedValue(["misc", "lp10", "lp2"] as never);
    const openDevice = vi.spyOn(fs, "open").mockResolvedValue(stubHandle);
    const bytes = new Uint8Array([27, 64]);
    await sendToPrinter("usb://auto", bytes);
    expect(readDevices).toHaveBeenCalledWith("/dev/usb");
    expect(openDevice).toHaveBeenCalledWith("/dev/usb/lp2", constants.O_WRONLY);
    expect(await fs.readFile(stub)).toEqual(Buffer.from(bytes));
  },
);

function stubLp(exitCode = 0) {
  const stdin = new PassThrough();
  const stderr = new PassThrough();
  const child = Object.assign(new ChildProcess(), { stdin, stderr });
  const chunks: Buffer[] = [];
  stdin.on("data", (chunk) => chunks.push(chunk));
  stdin.on("end", () => {
    stderr.end(exitCode ? "queue unavailable" : undefined);
    child.emit("close", exitCode, null);
  });
  return {
    chunks,
    spawnLp: vi.fn<NonNullable<TransportOptions["spawn"]>>(() => child),
  };
}

it.skipIf(process.platform !== "linux" && process.platform !== "darwin")(
  "passes a CUPS queue with shell characters as one argument and preserves every byte",
  async () => {
    const { chunks, spawnLp } = stubLp();
    const queue = "Front_Desk;$(stub)`stub`";
    const bytes = Buffer.alloc(60_000, 33);
    await sendToPrinter(`cups://${encodeURIComponent(queue)}`, bytes, {
      spawn: spawnLp,
    });
    expect(spawnLp).toHaveBeenCalledWith(
      "lp",
      ["-d", queue, "-o", "raw", "--", "-"],
      {
        stdio: ["pipe", "ignore", "pipe"],
        timeout: 5000,
      },
    );
    expect(Buffer.concat(chunks)).toEqual(bytes);
  },
);

it.skipIf(process.platform !== "linux" && process.platform !== "darwin")(
  "reports the stubbed lp process's queue error",
  async () => {
    const { spawnLp } = stubLp(1);
    await expect(
      sendToPrinter("cups://Front_Desk", new Uint8Array([1]), {
        spawn: spawnLp,
      }),
    ).rejects.toThrow("lp exited with 1: queue unavailable");
  },
);
