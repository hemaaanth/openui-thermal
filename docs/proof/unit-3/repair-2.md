# Repair cycle 2 (review of PR #2 at `8efbade`)

## The download rule

`web/src/job.ts` holds the page's print job: the current source, the width, Playback, and the last render. `main.ts` asks only `job.download()` for PNG and .bin.

The rule: the last render must be of exactly the current source at the current width. Nothing may be typing or waiting to render.

A path that changes the source or width makes an older render stale at once. These paths are: edit, gallery, share link, rejected link, Playback, width toggle and Reprint. `tooLarge()` also drops the last render.

## Browser check

The repro script is [repair-2-check.js](repair-2-check.js). Both heads were built as the inlined `file://` page and run with bb-browser in an isolated profile.

| Item | Step | `8efbade` 390×844 | `8efbade` 1440×900 | new 390×844 | new 1440×900 |
|---|---|---|---|---|---|
| 1 | Render `Card([Heading("Desk test")])` at 58 mm, then set hash `#w=80&z=4-IaBaOA-gAA` | PNG and .bin **on**, 3,088 B | **on**, 3,088 B | off, "none" | off, "none" |
| 2a | Edit gate slip, start Playback 50 ms later (inside the debounce), Finish | hash stays `slip=03-gate-change` | same | hash decodes to the edited source | same |
| 2b | Edit, wait, start Playback, press Copy link mid-print | link holds a prefix (79 / 71 of 532 chars) | prefix | link holds the full program | full |
| 3 | Share link of a 1-line program plus 600 lone CR | loaded, downloads on, 4,624 B, no issue | same | rejected, "more than 600 lines", downloads off, editor empty | same |
| 4 | `'root = Card([Text("' + 'hi '.repeat(600) + '")'`, editor scrolled to top, click issue L1:1822 | scrollTop 0 | 0 | 978 (bottom, caret in view) | 370 (bottom, caret in view) |
| 4b | Mid-line: `Text(hi×300), Nope("x"), Text(hi×300)`, click L1:924 at 390×844 | scrollTop 0, caret at y 694, off screen | not run | scrollTop 640, caret in view | not run |
| 5 | 375×812, select 58 mm, read the pan hint | "80 mm shown at 1:1…" | n/a | "58 mm shown at 1:1…" | n/a |

The repair-1 check (`repair-1-check.js`) was run again on the new build at 390×844. F1–F5 all pass. scrollWidth is 390 for all 16 slip and width pairs.

## Tests

- `web/test/job.test.ts` runs the `PrintJob` used by `main.ts` through these page transitions with real renders:
  - a good render, then a rejected share link
  - a late older render
  - a width change
  - an edit while a render is pending
  - invalid then valid source
  - Playback inside the debounce, partial renders, and an early stop
  - CR and CRLF sources
- It also checks that 601 lines with LF, CR or CRLF are over the limit.
- `web/test/share.test.ts` checks that a CR-only link over 600 lines is rejected, and that a CR or CRLF link loads as LF.
- These tests were copied onto `8efbade` and run there. `job.test.ts` fails because there is no page job module. The CR share test fails because the CR link loads.

## Not checked

- Items 4 and 5 have no unit test. They depend on browser layout. They were checked only in the browser, as above.
- No test drives `main.ts` itself in a DOM. There is no DOM test environment, and I did not add one. The transition test drives the `PrintJob` object that `main.ts` uses.
- I did not test real clipboard contents. Copy link was checked through the URL hash it writes.
