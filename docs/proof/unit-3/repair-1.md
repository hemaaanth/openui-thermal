# Repair cycle 1: browser check

The check script is [repair-1-check.js](repair-1-check.js). It ran in bb-browser (isolated profile) on the inlined build (`web/dist-inline/index.html`), at 390x844, DPR 3. The same script ran on the old head `cf11806` and on the repair head.

| Finding | What the check does | Old head `cf11806` | Repair |
|---|---|---|---|
| F1 | Valid slip, then an edit adds `Nope("x")`, then `Card([])`, then a parse error, then Playback. Reads PNG and .bin button state. | Both buttons stay on in every case. The .bin is 61,048 B for the unknown component and 1,168 B for the blank slip. | On only for the valid slip. Off at once on input ("none, rendering…"), and off for unknown component, blank slip ("Slip has no visible ink."), parse error and Playback. |
| F2 | Opens a 75-character share link that inflates to 40,000 newlines. | Editor gets 40,000 chars. The gutter builds 40,001 rows. 2.1 s. | Nothing loads. Gutter has 1 row. Status shows the size error. Downloads off. |
| F3 | Custom source, then Playback and Finish; Playback then 58 mm; Playback then Reprint. | Editor does not match the custom source after any of the three. Hash stays on 80 mm after the width change. | Editor equals the custom source after all three. Hash unchanged after Finish. Hash is `w=58` after the width change. |
| F4 | All 8 slips at 58 and 80 mm. Reads `documentElement.scrollWidth`. | Morning checklist: 401 at both widths. | 390 for all 16. |
| F5 | Synthetic Tab keydown in the editor. Reads the issue row elements. | Tab default prevented. Issue rows are three `SPAN`s. | Tab not prevented. Each issue row is one `BUTTON`. |

F7: at 390x844, DPR 1, the proof panel shows `1 dot = 1 px`, scrollWidth is 390 and the default paper is 58 mm. `web/test/scale.test.ts` now has `pickScale(390, 1)` equal to `{css: 1, device: 1, exact: true}`.

Not checked: real phones, a real paste from the clipboard (the paste guard uses the same `sourceTooLarge` as the input path and the share decoder), screen readers, Safari and Firefox.
