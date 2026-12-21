// Share links: the slip source and paper width live in the URL hash.
// Format: #w=80&z=<base64url(deflate-raw(utf8 source))>
// Fallback (no CompressionStream): #w=80&s=<base64url(utf8 source)>

import { MAX_SOURCE_BYTES, normalizeNewlines, sourceTooLarge } from "./limits";

export type ShareState = { source: string; width: 58 | 80 };
/** A share link that cannot be loaded: too much text, or broken. Nothing of it is loaded. */
export type ShareRejected = { rejected: string; width: 58 | 80 };

export const BROKEN_LINK = "Share link is broken. Its program could not be read. Pick a slip or paste a program.";

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

class TooLarge extends Error {}

/** Pipes bytes through a (de)compression stream. Stops and throws TooLarge past `limit` bytes. */
async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(stream).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new TooLarge();
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export async function encodeShare(state: ShareState): Promise<string> {
  const raw = new TextEncoder().encode(state.source);
  if (typeof CompressionStream === "function") {
    const packed = await pipe(raw, new CompressionStream("deflate-raw"));
    return `w=${state.width}&z=${toBase64Url(packed)}`;
  }
  return `w=${state.width}&s=${toBase64Url(raw)}`;
}

export async function decodeShare(hash: string): Promise<ShareState | ShareRejected | null> {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const width = params.get("w") === "58" ? 58 : 80;
  let raw: Uint8Array;
  try {
    const z = params.get("z");
    const s = params.get("s");
    if (z !== null) {
      if (z.length > MAX_SOURCE_BYTES * 2) return { rejected: "Share link is too long.", width };
      raw = await pipe(fromBase64Url(z), new DecompressionStream("deflate-raw"), MAX_SOURCE_BYTES);
    } else if (s !== null) {
      if (s.length > MAX_SOURCE_BYTES * 2) return { rejected: "Share link is too long.", width };
      raw = fromBase64Url(s);
    } else return null;
  } catch (e) {
    if (e instanceof TooLarge) return { rejected: "Share link holds more text than a slip allows.", width };
    // A z= or s= value that is not valid base64url, or not valid deflate data.
    return { rejected: BROKEN_LINK, width };
  }
  let text: string;
  try {
    // fatal: bytes that are not UTF-8 refuse the link instead of turning into U+FFFD and printing.
    text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    return { rejected: BROKEN_LINK, width };
  }
  const source = normalizeNewlines(text);
  const big = sourceTooLarge(source);
  return big ? { rejected: `Share link not loaded. ${big}`, width } : { source, width };
}

/** The issue text for a slip= link whose slip is not in the gallery. An empty slip= names no slip. */
export function unknownSlipMessage(id: string): string {
  const name = id.trim();
  return name
    ? `Share link names a slip that does not exist: ${name.slice(0, 40)}. Pick a slip.`
    : "Share link names no slip. Pick a slip.";
}

/** A gallery slip named by the link. */
export type SlipLink = { slip: string; width: 58 | 80 };

/**
 * What the page loads for a URL hash. Null means the hash holds no link (no slip, z or s).
 * A slip= that is present but not in `slipIds` (empty too) is refused, unless the link
 * also carries a program. A refused link keeps its own width, or `fallback` when it has none.
 */
export async function readLink(
  hash: string,
  slipIds: readonly string[],
  fallback: 58 | 80,
): Promise<SlipLink | ShareState | ShareRejected | null> {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const w = params.get("w");
  const width = w === "58" ? 58 : w === "80" ? 80 : fallback;
  const id = params.get("slip");
  if (id !== null) {
    if (slipIds.includes(id)) return { slip: id, width };
    if (!params.has("z") && !params.has("s")) return { rejected: unknownSlipMessage(id), width };
  }
  const shared = await decodeShare(hash);
  if (shared && "rejected" in shared) return { rejected: shared.rejected, width };
  return shared;
}
