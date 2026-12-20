# Core renderer

Use Node 20 or newer or a browser with ES modules. Set `DO_NOT_TRACK=1` before installing dependencies to disable the OpenUI package's installation telemetry.

```ts
import { getSystemPrompt, renderSlip } from "openui-thermal"

const width = 58
const prompt = getSystemPrompt({ width })
const result = await renderSlip('root = Card([Heading("Today"), Checklist(["Buy milk"])])', { width })
if (!result.ok) console.error(result.issues)
```

Only send a complete, successful job to a printer. Use `partial: true` for a streaming preview. Unknown components print as small labels with warnings. The prompt comes from the same OpenUI component schemas that the parser uses. See [basic slips](../examples/basic) for argument order and examples.

## Pixels and bytes

| Paper | Printable dots | Body columns | Heading columns |
| --- | ---: | ---: | ---: |
| 58 mm | 384 | 32 | 16 |
| 80 mm (default) | 576 | 48 | 24 |

The bitmap uses one bit per dot. Rows run from top to bottom. Each row begins on a byte boundary. The high bit of the first byte is the leftmost dot. A set bit is black. The physical estimate uses eight rows per mm. `heightMm` excludes the printer's feed and cut margin.

`bitmapToPng` writes a 1-bit grayscale PNG. An optional positive integer `scale` repeats pixels. `encodeEscpos` expects whole bytes per row. Its defaults are ESC @, GS v 0 in bands of 128 rows, ESC d 7 and GS V 0. Override `bandRows` on the encoder. Both the encoder and renderer accept `feedLines` from 0 to 255 and `cut` of `full`, `partial` or `none`. The decoder handles this command subset. It returns the raster separately from the init, feed and cut events.

## Limits

- The renderer accepts static slips. It does not run queries, mutations or actions. It limits source to 32,768 UTF-16 code units, 8,192 tokens and 256 statements. It bounds reference expansion, nesting and output height (16,384 rows).
- The default deadline is 2,000 ms. Checks run between synchronous operations. The deadline also bounds the wait for an image. A slow synchronous operation can overrun a check. The host must cancel its own image requests.
- `Image(alt, src)` uses the host's optional `loadImage` callback. Return grayscale bytes in row order, with 0 for black and 255 for white. Restrict sources in the loader. Missing images produce a warning and alternative text. The mountain stamp in the kitchen-sink example uses [a local fixture](../examples/basic/image-loader.ts).
- QR codes use UTF-8 bytes with a four-module quiet zone. A payload that cannot fit at three dots per module produces an error. The renderer substitutes a replacement glyph for unsupported characters.

## Reproduce

Run `npm run build`, `npm run check:browser` and `npm test`. Run `npm run render:examples` to replace the eight golden PNGs in [slips](slips). Inspect the changed images before accepting new goldens. Tests compare the PNG pixels and decoded printer bytes with the same bitmap and decode both alert QR codes with jsQR.
