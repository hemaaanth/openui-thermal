import { renderSlip, type RenderResult, type PaperWidth } from "../../src/index";
import { HEADLINE, PITCH, REPO_URL } from "./config";
import { Paper, paperCss, pickScale } from "./paper";
import { SLIPS, type Slip } from "./slips";
import { encodeShare, readLink } from "./share";
import { guideFor, guideSizeText } from "./guide";
import { binName, escposDownload, extraBlockers, pngDownload, saveDownload } from "./downloads";
import { MAX_SOURCE_CHARS, normalizeNewlines, sourceTooLarge } from "./limits";
import { PrintJob } from "./job";
import { AGENT_SNIPPETS } from "./agent";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

// ── Static text ──────────────────────────────────────────
$("#headline").textContent = HEADLINE;
$("#pitch").textContent = PITCH;
($("#repo-link") as HTMLAnchorElement).href = REPO_URL;
for (const s of AGENT_SNIPPETS) {
  const box = document.createElement("div");
  box.className = "snippet";
  const head = document.createElement("div");
  head.className = "snippet-head";
  const label = document.createElement("span");
  label.textContent = s.label;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn ghost small";
  btn.dataset.copy = s.id;
  btn.textContent = "Copy";
  const pre = document.createElement("pre");
  const code = document.createElement("code");
  code.textContent = s.text;
  pre.append(code);
  head.append(label, btn);
  box.append(head, pre);
  $("#snippets").append(box);
}

// ── State ────────────────────────────────────────────────
const state = {
  slip: null as Slip | null,
  /** The render on the paper. While editing it can be an older good print. */
  shown: null as RenderResult | null,
  name: "slip",
};
/** Source, width, Playback and the last render. Downloads come only from job.download(). */
const job = new PrintJob();
// Playback types a program while the paper prints. See playback() below.
let finishPlayback = false;
let playTimer = 0;

const machine = $("#machine");
const paper = new Paper($("#paper"));
const editor = $<HTMLTextAreaElement>("#source");
editor.maxLength = MAX_SOURCE_CHARS;
const gutter = $("#gutter");
const issuesEl = $("#issues");
const statusEl = $("#status");

paper.onState = (s) => machine.classList.toggle("is-printing", s === "printing");

// ── Scale ────────────────────────────────────────────────
function availableWidth() {
  const stage = $(".stage");
  const w = stage.clientWidth;
  return Math.min(w, 716);
}
function applyScale() {
  paper.setScale(pickScale(availableWidth(), window.devicePixelRatio || 1));
  updateProof();
  fitPan();
}

// ── Pan ──────────────────────────────────────────────────
// The paper keeps whole device px per dot. When it is wider than the stage it
// pans inside #pan. On a fresh print, start at the left edge of the printed area
// (80 mm on a phone), or centred when only the blank margins overflow (58 mm).
const pan = $("#pan");
function fitPan() {
  const sc = paper.currentScale;
  const over = paperCss(job.width, sc) - pan.clientWidth;
  const margin = (job.width === 58 ? 40 : 32) * sc.css;
  pan.scrollLeft = over > 0 ? Math.min(margin, over / 2) : 0;
  const printable = (job.width === 58 ? 384 : 576) * sc.css;
  const hint = $("#pan-hint");
  hint.hidden = printable <= pan.clientWidth;
  hint.textContent = `${job.width} mm shown at 1:1, wider than this screen. Swipe the paper →`;
}
/** True when 80 mm printed area cannot show at its scale without panning. */
function narrowScreen() {
  return 576 * paper.currentScale.css > pan.clientWidth;
}
let lastDpr = window.devicePixelRatio;
new ResizeObserver(() => applyScale()).observe($(".stage"));
setInterval(() => {
  if (window.devicePixelRatio !== lastDpr) {
    lastDpr = window.devicePixelRatio;
    applyScale();
  }
}, 1000);

// ── Rendering ────────────────────────────────────────────
let renderSeq = 0;
async function render(raw: string, mode: "print" | "instant" | "follow", partial = false) {
  const seq = ++renderSeq;
  const width = job.width;
  const source = normalizeNewlines(raw);
  const big = sourceTooLarge(source);
  if (big) {
    refuse(big);
    return null;
  }
  const result = await renderSlip(source, { width, partial });
  if (seq !== renderSeq) return null;
  job.rendered(source, width, result);
  const issues = partial ? [] : [...result.issues, ...extraBlockers(result)];
  // While editing, a broken program keeps the last good print on the paper
  // (dimmed) instead of feeding an empty stub. Downloads are off: they only
  // only ever come from job.download(), the render of the current source.
  const keep = !result.ok && mode === "instant" && state.shown?.ok === true && state.shown.width === width;
  machine.classList.toggle("stale", keep);
  if (keep) {
    showIssues(issues, false);
    statusEl.textContent += " · paper shows last good print";
    updateProof();
    return result;
  }
  const widthChanged = state.shown?.width !== width;
  state.shown = result;
  paper.show(result.bitmap, width, mode);
  if (widthChanged || mode === "print") fitPan();
  showPrinterWidth(width);
  showIssues(issues, partial);
  updateProof();
  // A clean print answers a refused link: its toast is no longer news.
  if (!partial && result.ok && issues.length === 0) hideRefusalToast();
  return result;
}

/** The printer label under the paper. */
function showPrinterWidth(width: PaperWidth) {
  machine.dataset.width = String(width);
  $("#printer-name").textContent = `OT-${width} · 203 dpi`;
}

/** Shows why a source or link was not loaded. Nothing is rendered or offered for it. */
function refuse(message: string) {
  renderSeq++;
  // Drop the last render: its bytes belong to a source that is no longer here.
  job.reject(sourceTooLarge(editor.value) ? "" : editor.value);
  machine.classList.toggle("stale", state.shown !== null);
  showIssues([{ severity: "error", message, line: 0, column: 0 }], false);
  updateProof();
}

function updateProof() {
  // PNG and .bin are offered only for the latest render of the current source,
  // and only when the CLI would print it too (see downloadable()).
  const ok = job.download();
  ($("#dl-bin") as HTMLButtonElement).disabled = !ok;
  ($("#dl-png") as HTMLButtonElement).disabled = !ok;
  $("#proof-bytes").textContent = ok ? `${ok.escpos.length.toLocaleString("en-US")} B` : (job.reason() ?? "none");
  // The nc hint names the file Download .bin would save now: this slip at the current width.
  $("#bin-name").textContent = binName(state.name, job.width);
  const r = state.shown;
  const sc = paper.currentScale;
  if (!r) return;
  $("#proof-mm").textContent = `${r.heightMm.toFixed(1)} mm`;
  $("#proof-dots").textContent = `${r.bitmap.width} dots`;
  $("#proof-scale").textContent = sc.exact
    ? `1 dot = ${sc.device} px`
    : `1 dot ≈ ${sc.device.toFixed(2)} px`;
  $("#proof-scale").title = sc.exact
    ? "Each printer dot is drawn as an exact square of device pixels."
    : "Scaled to fit this screen with nearest-neighbour sampling.";
}

// ── Issues and gutter ────────────────────────────────────
let issueLines = new Map<number, "bad" | "warn">();
// Soft-wrapped editor: a hidden mirror measures each source line so the
// line numbers stay next to the line they belong to.
const mirror = document.createElement("div");
mirror.className = "mirror";
mirror.setAttribute("aria-hidden", "true");
editor.parentElement!.append(mirror);
function drawGutter() {
  // Over the limits the gutter stays empty: one row per line would stall the page.
  if (sourceTooLarge(editor.value)) {
    mirror.replaceChildren();
    gutter.replaceChildren();
    return;
  }
  const lines = editor.value.split("\n");
  const cs = getComputedStyle(editor);
  mirror.style.width = `${editor.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)}px`;
  mirror.replaceChildren(
    ...lines.map((l) => {
      const d = document.createElement("div");
      d.textContent = l || " ";
      return d;
    }),
  );
  const heights = Array.from(mirror.children, (c) => (c as HTMLElement).offsetHeight);
  gutter.replaceChildren(
    ...heights.map((h, i) => {
      const d = document.createElement("div");
      d.style.height = `${h}px`;
      d.textContent = String(i + 1);
      const cls = issueLines.get(i + 1);
      if (cls) d.className = cls;
      return d;
    }),
  );
  gutter.scrollTop = editor.scrollTop;
}
new ResizeObserver(() => drawGutter()).observe(editor);
editor.addEventListener("scroll", () => (gutter.scrollTop = editor.scrollTop));

function showIssues(issues: RenderResult["issues"], pending = false) {
  issuesEl.replaceChildren();
  issueLines = new Map();
  for (const i of issues) {
    if (i.line) issueLines.set(i.line, i.severity === "error" ? "bad" : (issueLines.get(i.line) ?? "warn"));
    const li = document.createElement("li");
    li.className = i.severity;
    const row = document.createElement("button");
    row.type = "button";
    row.className = "issue";
    const sev = document.createElement("span");
    sev.className = "sev";
    sev.textContent = i.severity === "error" ? "ERROR" : "WARN";
    const pos = document.createElement("span");
    pos.className = "pos";
    pos.textContent = i.line ? `L${i.line}:${i.column ?? 1}` : "whole slip";
    const msg = document.createElement("span");
    msg.className = "msg";
    msg.textContent = i.message;
    row.append(sev, pos, msg);
    if (i.line) row.addEventListener("click", () => jumpTo(i.line, i.column));
    else row.disabled = true;
    li.append(row);
    issuesEl.append(li);
  }
  const errors = issues.filter((i) => i.severity === "error").length;
  const warns = issues.length - errors;
  statusEl.className = "status " + (pending ? "" : errors ? "bad" : warns ? "warn" : "ok");
  statusEl.textContent = pending
    ? "printing…"
    : errors || warns
      ? [errors && `${errors} error${errors > 1 ? "s" : ""}`, warns && `${warns} warning${warns > 1 ? "s" : ""}`]
          .filter(Boolean)
          .join(", ")
      : "parses clean";
  drawGutter();
}

function jumpTo(line?: number, column?: number) {
  if (!line) return;
  const lines = editor.value.split("\n");
  let at = 0;
  for (let i = 0; i < line - 1 && i < lines.length; i++) at += lines[i].length + 1;
  at += Math.max(0, (column ?? 1) - 1);
  editor.focus();
  editor.setSelectionRange(at, at);
  // Soft wrap: measure where the column falls inside its wrapped line, not
  // line × line-height. A marker span in the mirror row gives the exact offset.
  const rows = mirror.children;
  const target = rows[Math.min(line, rows.length) - 1] as HTMLElement | undefined;
  const first = rows[0] as HTMLElement | undefined;
  const lh = parseFloat(getComputedStyle(editor).lineHeight) || 20;
  if (!target || !first) return;
  const text = lines[Math.min(line, lines.length) - 1] ?? "";
  const col = Math.min(text.length, Math.max(0, (column ?? 1) - 1));
  const mark = document.createElement("span");
  mark.textContent = text.slice(col) || " ";
  target.replaceChildren(text.slice(0, col), mark);
  const y = mark.offsetTop - first.offsetTop;
  target.textContent = text || " ";
  editor.scrollTop = Math.max(0, y - 2 * lh);
}

// ── Editor ───────────────────────────────────────────────
let editTimer = 0;
editor.addEventListener("input", () => {
  if (job.playing) return;
  state.slip = null;
  state.name = "my-slip";
  markGallery();
  clearTimeout(editTimer);
  const big = sourceTooLarge(editor.value);
  if (big) {
    drawGutter();
    refuse(big);
    return;
  }
  // Downloads go off at once and come back only with the new render.
  const ticket = job.edit(editor.value);
  updateProof();
  drawGutter();
  editTimer = window.setTimeout(() => {
    // A slip, share link or refused link that came in after this keystroke wins.
    if (!job.editWaiting(ticket)) return;
    void render(editor.value, "instant");
    void writeHash();
  }, 220);
});
// A paste that would pass the limits is refused before it reaches the editor.
editor.addEventListener("paste", (e) => {
  const text = e.clipboardData?.getData("text/plain") ?? "";
  const next = editor.value.slice(0, editor.selectionStart) + text + editor.value.slice(editor.selectionEnd);
  const big = sourceTooLarge(next);
  if (big) {
    e.preventDefault();
    toast(`Paste refused. ${big}`);
  }
});
// Tab is not captured: it moves focus out of the editor, as everywhere else.

// ── Gallery ──────────────────────────────────────────────
const list = $("#gallery-list");
SLIPS.forEach((slip, idx) => {
  if (idx > 0 && SLIPS[idx - 1].hero && !slip.hero) {
    const sep = document.createElement("li");
    sep.className = "sep";
    sep.setAttribute("aria-hidden", "true");
    list.append(sep);
  }
  const li = document.createElement("li");
  const b = document.createElement("button");
  b.type = "button";
  b.className = "slip-btn";
  b.dataset.id = slip.id;
  b.innerHTML = `<span class="num"></span><span class="t"></span><span class="n"></span>`;
  b.querySelector(".num")!.textContent = String(idx + 1).padStart(2, "0");
  b.querySelector(".t")!.textContent = slip.title;
  b.querySelector(".n")!.textContent = slip.note;
  b.addEventListener("click", () => {
    loadSlip(slip, "print");
    if (window.innerWidth <= 820) $(".stage").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  li.append(b);
  list.append(li);
});

function markGallery() {
  list.querySelectorAll<HTMLButtonElement>(".slip-btn").forEach((b) => {
    b.setAttribute("aria-current", String(b.dataset.id === state.slip?.id));
  });
  $("#editor-label").textContent = state.slip ? `OpenUI Lang · ${state.slip.id}.oui` : "OpenUI Lang";
}

function loadSlip(slip: Slip, mode: "print" | "instant") {
  stopPlayback();
  clearTimeout(editTimer);
  hideRefusalToast();
  state.slip = slip;
  state.name = slip.id.replace(/^\d+-/, "");
  editor.value = slip.source;
  job.setSource(slip.source);
  editor.scrollTop = 0;
  markGallery();
  drawGutter();
  void render(slip.source, mode);
  void writeHash();
}

// ── Width toggle ─────────────────────────────────────────
document.querySelectorAll<HTMLButtonElement>(".seg button").forEach((b) => {
  b.addEventListener("click", () => setWidth(Number(b.dataset.width) as PaperWidth, true));
});
function setWidth(width: PaperWidth, print: boolean) {
  job.setWidth(width);
  updateProof();
  fitPan();
  showGuideSize();
  document.querySelectorAll<HTMLButtonElement>(".seg button").forEach((b) => {
    b.setAttribute("aria-checked", String(Number(b.dataset.width) === width));
  });
  if (!print) return;
  if (job.playing) stopPlayback();
  void render(editor.value, "print");
  void writeHash();
}

// ── Skip, reprint ────────────────────────────────────────
function skip() {
  if (job.playing) {
    finishPlayback = true;
    return;
  }
  paper.skip();
}
$("#paper").addEventListener("click", () => paper.printing && skip());
$("#skip").addEventListener("click", skip);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && (paper.printing || job.playing)) skip();
});
$("#reprint").addEventListener("click", () => {
  stopPlayback();
  void render(editor.value, "print");
  void writeHash();
});

// ── Playback: types the current program while the paper prints ──
const playBtn = $<HTMLButtonElement>("#playback");

/** Ends Playback and puts the full source back in the editor, unchanged. */
function stopPlayback() {
  if (!job.playing) return;
  job.stopPlay();
  clearTimeout(playTimer);
  editor.value = job.source;
  drawGutter();
  updateProof();
  editor.readOnly = false;
  playBtn.textContent = "Playback";
  $("#playback-tag").hidden = true;
}

async function playback() {
  if (job.playing) {
    finishPlayback = true;
    return;
  }
  // Types whatever is in the editor. Only an empty editor gets the first slip.
  if (!editor.value.trim()) {
    loadSlip(SLIPS[0], "instant");
  }
  clearTimeout(editTimer);
  if (sourceTooLarge(editor.value)) return;
  const full = normalizeNewlines(editor.value);
  job.startPlay(full);
  finishPlayback = false;
  editor.readOnly = true;
  playBtn.textContent = "Finish";
  $("#playback-tag").hidden = false;
  editor.value = "";
  drawGutter();
  // Start from a blank paper.
  await render("", "follow", true);
  let at = 0;
  let lastRender = 0;
  const step = async () => {
    if (!job.playing) return;
    if (finishPlayback) at = full.length;
    // Type in short bursts: faster through long strings, a beat at line ends.
    const ch = full[at] ?? "";
    at = Math.min(full.length, at + (ch === "\n" ? 1 : 2 + Math.floor(Math.random() * 3)));
    editor.value = full.slice(0, at);
    editor.scrollTop = editor.scrollHeight;
    drawGutter();
    const now = performance.now();
    if (at >= full.length) {
      const r = await render(full, "follow", false);
      if (r) paper.finish();
      stopPlayback();
      // An edit made just before Playback never wrote its link: write it now.
      void writeHash();
      return;
    }
    if (now - lastRender > 140) {
      lastRender = now;
      await render(full.slice(0, at), "follow", true);
    }
    playTimer = window.setTimeout(step, full[at - 1] === "\n" ? 90 : 16);
  };
  step();
}
playBtn.addEventListener("click", () => void playback());

// ── Downloads ────────────────────────────────────────────
// The click checks again: a disabled state can lag one frame behind an edit.
$("#dl-png").addEventListener("click", () => {
  const r = job.download();
  if (r) saveDownload(pngDownload(r, state.name));
});
$("#dl-bin").addEventListener("click", () => {
  const r = job.download();
  if (r) saveDownload(escposDownload(r, state.name));
});

// ── Copy helpers ─────────────────────────────────────────
const toastEl = $("#toast");
let toastTimer = 0;
/** True while the toast shows why a link was refused. */
let refusalToast = false;
function toast(text: string, ms = 1600, refusal = false) {
  toastEl.textContent = text;
  toastEl.classList.add("show");
  refusalToast = refusal;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), ms);
}
function hideRefusalToast() {
  if (!refusalToast) return;
  refusalToast = false;
  clearTimeout(toastTimer);
  toastEl.classList.remove("show");
}
async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = document.createElement("textarea");
    t.value = text;
    document.body.append(t);
    t.select();
    document.execCommand("copy");
    t.remove();
  }
  toast(done);
}
document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((b) => {
  b.addEventListener("click", () =>
    copy(AGENT_SNIPPETS.find((s) => s.id === b.dataset.copy)?.text ?? "", "Copied"),
  );
});
/** The size shown is the size of the guide Copy puts on the clipboard: the one for the current width. */
function showGuideSize() {
  $("#guide-size").textContent = guideSizeText(job.width);
}
showGuideSize();
$("#copy-guide").addEventListener("click", () => copy(guideFor(job.width), "Agent guide copied"));

// ── Share link ───────────────────────────────────────────
async function writeHash() {
  const hash = state.slip
    ? `slip=${state.slip.id}&w=${job.width}`
    : // During Playback the editor holds a half-typed prefix; the link carries the full program.
      await encodeShare({ source: job.source, width: job.width });
  history.replaceState(null, "", `#${hash}`);
}
$("#share").addEventListener("click", async () => {
  await writeHash();
  await copy(location.href, "Link copied");
});

async function readHash(): Promise<boolean> {
  // No width in the link: a refused link keeps the default for this screen.
  const link = await readLink(location.hash, SLIPS.map((s) => s.id), job.width);
  if (!link) return false;
  if ("rejected" in link) {
    rejectLink(link.rejected, link.width);
    return true;
  }
  if ("slip" in link) {
    setWidth(link.width, false);
    loadSlip(SLIPS.find((s) => s.id === link.slip)!, "print");
    return true;
  }
  stopPlayback();
  clearTimeout(editTimer);
  hideRefusalToast();
  setWidth(link.width, false);
  state.slip = null;
  state.name = "shared-slip";
  editor.value = link.source;
  job.setSource(link.source);
  markGallery();
  drawGutter();
  void render(link.source, "print");
  return true;
}
/** A link that loads nothing: empty editor, the link's width, the reason in the issue list, no downloads. */
function rejectLink(message: string, width: PaperWidth) {
  stopPlayback();
  // A keystroke just before the link must not render or rewrite the URL after it.
  clearTimeout(editTimer);
  setWidth(width, false);
  state.slip = null;
  state.name = "my-slip";
  editor.value = "";
  markGallery();
  drawGutter();
  // The label and the .bin name follow the width now selected, even while the
  // paper still shows the previous print (dimmed).
  showPrinterWidth(width);
  refuse(message);
  // The issue list can sit below the fold on a phone; say it where the visitor is looking too.
  toast(message, 6000, true);
}
window.addEventListener("hashchange", () => void readHash());

// ── Boot ─────────────────────────────────────────────────
applyScale();
// Phones default to 58 mm: 384 dots show whole at 1 CSS px per dot. 80 mm stays
// one tap away and pans at the same exact scale.
if (narrowScreen()) setWidth(58, false);
if (!(await readHash())) loadSlip(SLIPS[0], "print");
