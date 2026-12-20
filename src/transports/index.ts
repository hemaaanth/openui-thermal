import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { constants, createWriteStream } from "node:fs";
import { access, open, readdir, stat } from "node:fs/promises";
import { Socket } from "node:net";
import { dirname } from "node:path";
import { Readable, type Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { bitmapToPng, decodeEscpos } from "../index.js";
import { parsePrinterTarget } from "./target.js";

const DEFAULT_TIMEOUT = 5000;
const CHUNK_SIZE = 16 * 1024;
const exec = promisify(execFile);

export interface TransportOptions {
  timeoutMs?: number;
  stdout?: Writable;
  spawn?: typeof spawn;
}

function* chunks(bytes: Uint8Array) {
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    yield bytes.subarray(offset, offset + CHUNK_SIZE);
  }
}

function byteStream(bytes: Uint8Array) {
  return Readable.from(chunks(bytes), { objectMode: false });
}

async function tcp(
  host: string,
  port: number,
  timeoutMs: number,
  bytes?: Uint8Array,
) {
  const socket = new Socket({ allowHalfOpen: true });
  const connectTimeout = setTimeout(() => {
    socket.destroy(new Error(`Connection timed out after ${timeoutMs} ms.`));
  }, timeoutMs);

  try {
    const connected = once(socket, "connect");
    socket.connect(port, host);
    await connected;
    clearTimeout(connectTimeout);

    if (bytes) {
      socket.setTimeout(timeoutMs, () => {
        socket.destroy(
          new Error(`Printer write timed out after ${timeoutMs} ms.`),
        );
      });
      await pipeline(byteStream(bytes), socket);
    }
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === "ECONNREFUSED")
      throw new Error("Connection refused.", { cause: error });
    if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
      throw new Error(`DNS lookup failed for ${host} (${code}).`, {
        cause: error,
      });
    }
    throw error;
  } finally {
    clearTimeout(connectTimeout);
    socket.destroy();
  }
}

async function usbPath(path?: string) {
  if (process.platform !== "linux") {
    throw new Error(
      "Raw USB requires Linux usblp. Use a print queue via cups:// on macOS or a TCP print bridge on Windows.",
    );
  }

  if (path) return path;
  const directory = "/dev/usb";
  let devices: string[];
  try {
    devices = await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    devices = [];
  }
  const first = devices
    .filter((device) => /^lp\d+$/.test(device))
    .sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)))[0];
  if (!first) throw new Error("No Linux usblp printer found at /dev/usb/lp*.");
  return `${directory}/${first}`;
}

function requireCups() {
  if (process.platform !== "linux" && process.platform !== "darwin") {
    throw new Error("CUPS print queues require macOS or Linux.");
  }
}

async function cups(
  queue: string,
  bytes: Uint8Array,
  spawnLp: typeof spawn,
  timeoutMs: number,
) {
  requireCups();
  const child = spawnLp("lp", ["-d", queue, "-o", "raw", "--", "-"], {
    stdio: ["pipe", "ignore", "pipe"],
    timeout: timeoutMs,
  });
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (text) => {
    stderr = (stderr + text).slice(-4096);
  });

  const [closed, written] = await Promise.allSettled([
    once(child, "close"),
    pipeline(byteStream(bytes), child.stdin),
  ]);
  if (closed.status === "rejected") throw closed.reason;
  const [code, signal] = closed.value;
  if (code !== 0)
    throw new Error(
      `lp exited with ${signal ?? code}${stderr.trim() ? `: ${stderr.trim()}` : "."}`,
    );
  if (written.status === "rejected") throw written.reason;
}

export async function listPrinterQueues(): Promise<string[]> {
  requireCups();
  const { stdout } = await exec("lpstat", ["-e"], { timeout: DEFAULT_TIMEOUT });
  return stdout.trim().split(/\r?\n/).filter(Boolean);
}

export async function checkPrinter(
  target: string,
  connect = false,
): Promise<string> {
  const printer = parsePrinterTarget(target);
  switch (printer.kind) {
    case "tcp":
      if (connect) await tcp(printer.host, printer.port, DEFAULT_TIMEOUT);
      return connect
        ? "TCP connection opened."
        : "TCP URI valid. Use --connect to test the connection.";
    case "usb": {
      const path = await usbPath(printer.path);
      await access(path, constants.W_OK);
      return `Device is writable at ${path}.`;
    }
    case "cups":
      if (
        !(await listPrinterQueues()).some(
          (queue) => queue.toLowerCase() === printer.queue.toLowerCase(),
        )
      ) {
        throw new Error(`Queue ${printer.queue} was not listed by lpstat -e.`);
      }
      return "CUPS queue found.";
    case "file":
    case "emulator": {
      const entry = await stat(printer.path).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
        },
      );
      if (entry?.isDirectory())
        throw new Error("The output path points to a directory.");
      await access(
        entry ? printer.path : dirname(printer.path),
        constants.W_OK,
      );
      return "Output path is writable.";
    }
    case "stdout":
      return "Standard output target is available.";
  }
}

export async function sendToPrinter(
  target: string,
  bytes: Uint8Array,
  options: TransportOptions = {},
): Promise<{ bytesSent: number; target: string }> {
  const printer = parsePrinterTarget(target);
  if (bytes.length === 0) throw new Error("Cannot send an empty ESC/POS job.");
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT;
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 2_147_483_647
  ) {
    throw new Error(
      "Transport timeout must be a positive integer in milliseconds.",
    );
  }
  try {
    switch (printer.kind) {
      case "tcp":
        await tcp(printer.host, printer.port, timeoutMs, bytes);
        break;
      case "cups":
        await cups(printer.queue, bytes, options.spawn ?? spawn, timeoutMs);
        break;
      case "usb": {
        const device = await open(
          await usbPath(printer.path),
          constants.O_WRONLY,
        );
        await pipeline(byteStream(bytes), device.createWriteStream());
        break;
      }
      case "file":
        await pipeline(byteStream(bytes), createWriteStream(printer.path));
        break;
      case "emulator": {
        const png = bitmapToPng(decodeEscpos(bytes).bitmap);
        await pipeline(byteStream(png), createWriteStream(printer.path));
        break;
      }
      case "stdout":
        await pipeline(byteStream(bytes), options.stdout ?? process.stdout, {
          end: false,
        });
        break;
    }
    return { bytesSent: bytes.length, target };
  } catch (error) {
    throw new Error(`Printer ${target}: ${(error as Error).message}`, {
      cause: error,
    });
  }
}
