// Share links: the slip source and paper width live in the URL hash.
// Format: #w=80&z=<base64url(deflate-raw(utf8 source))>
// Fallback (no CompressionStream): #w=80&s=<base64url(utf8 source)>

export type ShareState = { source: string; width: 58 | 80 };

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

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const piped = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(piped).arrayBuffer());
}

export async function encodeShare(state: ShareState): Promise<string> {
  const raw = new TextEncoder().encode(state.source);
  if (typeof CompressionStream === "function") {
    const packed = await pipe(raw, new CompressionStream("deflate-raw"));
    return `w=${state.width}&z=${toBase64Url(packed)}`;
  }
  return `w=${state.width}&s=${toBase64Url(raw)}`;
}

export async function decodeShare(hash: string): Promise<ShareState | null> {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const width = params.get("w") === "58" ? 58 : 80;
  try {
    const z = params.get("z");
    if (z !== null) {
      const raw = await pipe(fromBase64Url(z), new DecompressionStream("deflate-raw"));
      return { source: new TextDecoder().decode(raw), width };
    }
    const s = params.get("s");
    if (s !== null) return { source: new TextDecoder().decode(fromBase64Url(s)), width };
  } catch {
    return null;
  }
  return null;
}
