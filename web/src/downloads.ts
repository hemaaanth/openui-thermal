import type { RenderResult } from "../../src/index";

export type Download = { filename: string; mime: string; bytes: Uint8Array };

function stem(name: string, width: number) {
  const safe = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "slip";
  return `${safe}-${width}mm`;
}

/** The exact bytes a printer would get: the renderer's ESC/POS job, untouched. */
export function escposDownload(result: RenderResult, name: string): Download {
  return { filename: `${stem(name, result.width)}.bin`, mime: "application/octet-stream", bytes: result.escpos };
}

/** The renderer's own PNG of the bitmap. */
export function pngDownload(result: RenderResult, name: string): Download {
  return { filename: `${stem(name, result.width)}.png`, mime: "image/png", bytes: result.png };
}

export function saveDownload(d: Download) {
  const url = URL.createObjectURL(new Blob([d.bytes as BlobPart], { type: d.mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = d.filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
