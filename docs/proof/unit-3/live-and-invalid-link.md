# Live smoke check and invalid share links

## Live page (main b53e8d0)

URL: https://hemaaanth.github.io/openui-thermal/

Browser: bb-browser (Chromium, isolated profile). Run at 1440×900 DPR 1 and 390×844 DPR 3.

| Shot | location.href at capture |
| --- | --- |
| [live-d1440.png](live-d1440.png) | `https://hemaaanth.github.io/openui-thermal/#slip=01-email-triage&w=80` |
| [live-m390.png](live-m390.png) | `https://hemaaanth.github.io/openui-thermal/#slip=01-email-triage&w=58` |

The URL bar is not in a page capture, so location.href is recorded here.

Checked at both sizes:
- First load draws the paper. A phone starts at 58 mm with no page side-scroll.
- Slips 02, 04 and 07 render, and the hash follows.
- The 58/80 toggle works, and downloads stay on.
- Editing one line: parses clean, downloads on, and the hash switches to `z=`.
- Breaking one line: an error shows, downloads go off, and the paper keeps the last good print, dimmed.
- Playback: no downloads while it plays. At the end the editor equals the source and downloads come back.
- Copy link: the link, opened in a new tab, loads the same source, width and byte count.
- Downloads: `#slip=03-gate-change&w=58` gives a `.png` (3,856 B) and a `.bin` (39,952 B). Both are byte-equal (`cmp`) to a fresh Node `renderSlip` at b53e8d0.
- Network: the only host is hemaaanth.github.io, plus one inline `data:` SVG.
- Console and page errors: none.

## Invalid share links (this branch)

Before this branch, `#w=80&z=!!!` was ignored without a word: the page loaded slip 01.

Now a share link that cannot be read loads nothing and says so:
- The editor is empty. The width comes from the link's `w=`. If the link has no `w=`, the width stays as it is.
- The issue list shows: "Share link is broken. Its program could not be read. Pick a slip or paste a program."
- The same text shows as a 6 s toast. On a phone the issue list sits below the fold.
- Downloads are off (`job.reject`). If a print was already on the paper, it stays dimmed, as for an over-limit link.
- A `slip=` id that does not exist is handled the same way.
- Picking a slip or typing a program recovers as usual.

| Shot | State |
| --- | --- |
| [invalid-link-d1440.png](invalid-link-d1440.png) | `#w=80&z=!!!` after slip 03: old print dimmed, editor empty, error and toast |
| [invalid-link-m390.png](invalid-link-m390.png) | first load of `#z=!!!` on a phone: 58 mm, nothing printed, toast |

Fixed on the way:
- The toast was drawn under the paper at desktop widths. This hid "Link copied". It now has `z-index: 10`.
- The HTML printer label said `TM-80` until JS ran. It now says `OT-80`, the same as JS.
- The Source link was `href="#"` until JS ran. It now holds the repo URL in the HTML.
- The agent guide size line now follows the width toggle and names the width. At 58 mm and 80 mm the guides have the same length (4,587 characters) but different text. Copy agent guide copies the guide for the shown width.

### Repair cycle 1 (review 4)

All checks below ran on the inline production build (`web/dist-inline/index.html`) in bb-browser, at 1440x900 and 390x844.

- An empty `slip=` is now refused like any unknown slip. The message is "Share link names no slip. Pick a slip."
  - Repro from the review: 58 mm, render `root = Card([Heading("Desk test")])` (3,088 B .bin), then set `#w=80&slip=`. Result: editor empty, issue and toast shown, both downloads off, label `OT-80`, nc hint `my-slip-80mm.bin`. With `disabled` removed by hand, clicking both download buttons saved nothing.
  - A fresh load of `#w=80&slip=` shows the same refusal. It no longer shows slip 01.
- A keystroke just before a link no longer overrides it. The edit timer is cleared in `rejectLink()`, `loadSlip()` and the share-link path. The timer also checks `job.editWaiting(ticket)`, so a stale timer does nothing. Checked: type, then set `#w=80&z=!!!` 50 ms later; after 1.5 s the hash and message are unchanged. The same with a valid `slip=` link: the slip stays.
- `s=` and `z=` bytes that are not UTF-8 are refused as broken. They no longer print U+FFFD. Checked `#s=cm9vdCA9IENhcmQoW1RleHQoIv8iKV0p` and a `z=` of the same bytes.
- The toast wraps long words. A 40-`W` slip name fits the phone toast: 358 px wide, scroll width 358 px.
- The refusal toast hides when a slip loads or a clean render lands.
- After a refusal, the printer label and the nc file name follow the selected width.

| Shot | State |
| --- | --- |
| [empty-slip-link-d1440.png](empty-slip-link-d1440.png) | review repro: Desk test at 58 mm, then `#w=80&slip=` |
| [empty-slip-link-m390.png](empty-slip-link-m390.png) | fresh load of `#w=80&slip=` on a phone |
| [long-slip-name-toast-m390.png](long-slip-name-toast-m390.png) | `#slip=` + 40 `W` on a phone: the toast wraps |

Still true: a dimmed previous print keeps its own Paper and Width numbers (for example 384 dots under an 80 mm label). It is the print on the paper; downloads are off.
