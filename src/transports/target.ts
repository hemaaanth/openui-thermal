import { isIP } from "node:net";
import { fileURLToPath } from "node:url";

export type PrinterTarget =
  | { kind: "tcp"; host: string; port: number }
  | { kind: "cups"; queue: string }
  | { kind: "usb"; path?: string }
  | { kind: "file" | "emulator"; path: string }
  | { kind: "stdout" };

const usbDevice = /^\/dev\/usb\/lp\d+$/;
const dnsLabel = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i;

export function parsePrinterTarget(target: string): PrinterTarget {
  const match = /^([a-z]+):\/\/([^\s?#]*)$/u.exec(target);
  if (!match || /[\u0000-\u001f\u007f]/u.test(target)) {
    throw new Error(
      "Expected a printer URI without whitespace, queries, or fragments.",
    );
  }

  const [, scheme, address] = match;
  switch (scheme) {
    case "tcp": {
      const fields = /^(?:\[([\da-f:.]+)\]|([\w.-]+)):(\d{1,5})$/i.exec(
        address,
      );
      if (fields) {
        const [, ipv6, hostname, rawPort] = fields;
        const host = ipv6 ?? hostname;
        const port = Number(rawPort);
        const validHost = ipv6
          ? isIP(host) === 6
          : /^[\d.]+$/.test(host)
            ? isIP(host) === 4
            : host.length <= 253 &&
              host
                .replace(/\.$/, "")
                .split(".")
                .every((label) => dnsLabel.test(label));
        if (!validHost) throw new Error(`Invalid TCP host: ${host}.`);
        if (port >= 1 && port <= 65535) return { kind: "tcp", host, port };
      }
      throw new Error("Expected tcp://host:port with a port from 1 to 65535.");
    }
    case "usb":
      if (address === "auto") return { kind: "usb" };
      throw new Error("Expected usb://auto or file:///dev/usb/lp0.");
    case "cups": {
      const queue = decodeURIComponent(address);
      if (
        /^[\x21-\x7e]+$/.test(queue) &&
        !/[/#\\]/.test(queue) &&
        !queue.startsWith("-")
      ) {
        return { kind: "cups", queue };
      }
      throw new Error("Expected cups://<queue-name>.");
    }
    case "file": {
      if (
        !address.startsWith("/") ||
        address.startsWith("//") ||
        address.includes("\\")
      ) {
        throw new Error(
          "Expected file:/// followed by an absolute local path.",
        );
      }
      const posixPath = fileURLToPath(target, { windows: false });
      if (usbDevice.test(posixPath)) return { kind: "usb", path: posixPath };
      const path = fileURLToPath(target);
      if (/[\u0000-\u001f\u007f]/u.test(path))
        throw new Error("Invalid file path.");
      return { kind: "file", path };
    }
    case "emulator": {
      const path = decodeURIComponent(address);
      if (
        /[\u0000-\u001f\u007f]/u.test(path) ||
        !/[^/\\]\.(?:png)$/i.test(path)
      ) {
        throw new Error("Expected emulator:// followed by a .png path.");
      }
      return { kind: "emulator", path };
    }
    case "stdout":
      if (!address) return { kind: "stdout" };
      throw new Error("Expected stdout:// with no path.");
    default:
      throw new Error(`Unknown printer URI scheme: ${scheme}.`);
  }
}
