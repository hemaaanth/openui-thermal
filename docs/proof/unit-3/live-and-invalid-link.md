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
