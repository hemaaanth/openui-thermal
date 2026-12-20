# Core renderer

Use Node 20 or newer or a browser with ES modules. Set `DO_NOT_TRACK=1` before installing dependencies to disable the OpenUI package's installation telemetry.

```ts
import { getSystemPrompt, renderSlip } from "openui-thermal"

const width = 58
const prompt = getSystemPrompt({ width })
const result = await renderSlip('root = Card([Heading("Today"), Checklist(["Buy milk"])])', { width })
if (!result.ok) console.error(result.issues)
```

Only send a complete, successful job to a printer. A failed render returns `ok: false` and an empty `escpos` array. It cannot feed or cut paper. The bitmap and PNG retain any completed preview. If rendering stops before the preview is ready, both show one blank row.

Use `partial: true` for a streaming preview. Unknown components print as small labels with warnings. The prompt comes from the same OpenUI component schemas that the parser uses. See [basic slips](../examples/basic) for argument order and examples.

## Pixels and bytes

| Paper | Printable dots | Body columns | Heading columns |
| --- | ---: | ---: | ---: |
| 58 mm | 384 | 32 | 16 |
| 80 mm (default) | 576 | 48 | 24 |

Small labels use 11×22 cells. A full line holds 34 characters on 58 mm paper or 52 on 80 mm paper. The font generator expands each ink dot into a solid 2×2 block. It adjusts `@` and `%` to keep the openings clear. See the [80 mm specimen](slips/label-specimen-80.png) and its [OpenUI source](../examples/label-specimen.oui).

The bitmap uses one bit per dot. Rows run from top to bottom. Each row begins on a byte boundary. The high bit of the first byte is the leftmost dot. A set bit is black. The physical estimate uses eight rows per mm. `heightMm` excludes the printer's feed and cut margin.

`bitmapToPng` writes a 1-bit grayscale PNG. An optional positive integer `scale` repeats pixels. `encodeEscpos` expects whole bytes per row. Its defaults are ESC @, GS v 0 in bands of 128 rows, ESC d 7 and GS V 0. Override `bandRows` on the encoder. Both the encoder and renderer accept `feedLines` from 0 to 255 and `cut` of `full`, `partial` or `none`. The decoder handles this command subset. It returns the raster separately from the init, feed and cut events.

## Render options

- `width` accepts the numbers 58 and 80. Omitting it selects 80 mm. Invalid widths, cut modes or feed counts return an error before rendering. The standalone `encodeEscpos` function throws on invalid job settings.
- Above `WARN_HEIGHT_MM` (300 mm), a slip within the cap prints with a warning. A slip above `maxHeightMm` fails with an issue that includes the measured height and the cap. The default is `DEFAULT_MAX_HEIGHT_MM` (600 mm). Supply a positive finite number to change it.
- `MAX_HEIGHT_ROWS` (16,384 rows) is the absolute ceiling. At `DOTS_PER_MM` (8), that is `HARD_MAX_HEIGHT_MM` (2,048 mm). A larger setting cannot raise this ceiling.
- `timeoutMs` defaults to `DEFAULT_TIMEOUT_MS` (2,000 ms). Zero, negative and non-finite values use the default.

## Known limits

- Text starts at dot 0 with no side margin. A 58 mm clone with a narrower print head can clip the edges.
- The main glyph range is U+0020–U+04FF. Unsupported glyphs print as a replacement character, including emoji, CJK, Arabic and Devanagari. A few extra symbols and punctuation substitutions are available outside the main range.
- `npm run check:browser` verifies that the browser bundle has no Node imports. It does not run a browser.
- The renderer accepts static slips. It does not run queries, mutations or actions. It limits source to 32,768 UTF-16 code units, 8,192 tokens and 256 statements. It also bounds nesting and reference expansion.
- Deadline checks run between synchronous operations. The deadline also bounds the wait for an image. A slow synchronous operation can overrun a check. The host must cancel its own image requests.
- `Image(alt, src)` uses the host's optional `loadImage` callback. Return grayscale bytes in row order, with 0 for black and 255 for white. Restrict sources in the loader. Missing images produce a warning and alternative text. The mountain stamp in the kitchen-sink example uses [a local fixture](../examples/basic/image-loader.ts).
- QR codes use UTF-8 bytes with a four-module quiet zone. A payload that cannot fit at three dots per module produces an error.

## Reproduce

Run `npm run build`, `npm run check:browser` and `npm test`. Run `npm run render:examples` to replace the eight golden PNGs in [slips](slips). Inspect the changed images before accepting new goldens. Tests compare the PNG pixels and decoded printer bytes with the same bitmap and decode both alert QR codes with jsQR.

To rebuild the embedded fonts, extract the Terminus 4.49 archive linked in [NOTICE](../NOTICE). Run `node scripts/bake-fonts.mjs <directory-of-bdf-files>`. After rebuilding the package, regenerate the specimen with `node dist/cli/index.js preview examples/label-specimen.oui --width 80 -o docs/slips/label-specimen-80.png`.
