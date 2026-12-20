import { renderSlip, getSystemPrompt, type RenderResult, type PaperWidth } from "../../src/index";
import { HEADLINE, PITCH, REPO_URL } from "./config";
import { Paper, paperCss, pickScale } from "./paper";
import { SLIPS, type Slip } from "./slips";
import { decodeShare, encodeShare } from "./share";
import { blockReason, downloadable, escposDownload, extraBlockers, pngDownload, saveDownload } from "./downloads";
import { MAX_SOURCE_CHARS, sourceTooLarge } from "./limits";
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
  width: 80 as PaperWidth,
  slip: null as Slip | null,
  /** The latest render of the editor source. Downloads come only from this. */
  result: null as RenderResult | null,
  /** The render on the paper. While editing it can be an older good print. */
  shown: null as RenderResult | null,
  /** An edit is waiting to render. Downloads stay off until it does. */
  pending: false,
  name: "slip",
};
// Playback types a program while the paper prints. See playback() below.
let playing = false;
let finishPlayback = false;
let playTimer = 0;
let playSource = "";
const job = () => ({ playing, pending: state.pending });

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
  const over = paperCss(state.width, sc) - pan.clientWidth;
  const margin = (state.width === 58 ? 40 : 32) * sc.css;
  pan.scrollLeft = over > 0 ? Math.min(margin, over / 2) : 0;
  const printable = (state.width === 58 ? 384 : 576) * sc.css;
  $("#pan-hint").hidden = printable <= pan.clientWidth;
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
async function render(source: string, mode: "print" | "instant" | "follow", partial = false) {
  const seq = ++renderSeq;
  const width = state.width;
  const big = sourceTooLarge(source);
  if (big) {
    state.result = null;
    state.pending = false;
    tooLarge(big);
    return null;
  }
  const result = await renderSlip(source, { width, partial });
  if (seq !== renderSeq) return null;
  state.result = result;
  state.pending = false;
  const issues = partial ? [] : [...result.issues, ...extraBlockers(result)];
  // While editing, a broken program keeps the last good print on the paper
  // (dimmed) instead of feeding an empty stub. Downloads are off: they only
  // ever come from state.result, the render of the current source.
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
  machine.dataset.width = String(width);
  $("#printer-name").textContent = `OT-${width} · 203 dpi`;
  showIssues(issues, partial);
  updateProof();
  return result;
}

/** Source over the size limits: say so, draw nothing, offer nothing. */
function tooLarge(message: string) {
  renderSeq++;
  machine.classList.toggle("stale", state.shown !== null);
  showIssues([{ severity: "error", message, line: 0, column: 0 }], false);
  updateProof();
}

function updateProof() {
  // PNG and .bin are offered only for the latest render of the current source,
  // and only when the CLI would print it too (see downloadable()).
  const ok = downloadable(state.result, job());
  ($("#dl-bin") as HTMLButtonElement).disabled = !ok;
  ($("#dl-png") as HTMLButtonElement).disabled = !ok;
  $("#proof-bytes").textContent = ok ? `${state.result!.escpos.length.toLocaleString("en-US")} B` : (blockReason(state.result, job()) ?? "none");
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
  $("#bin-name").textContent = escposDownload(state.result ?? r, state.name).filename;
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
  // Soft wrap: use the measured offset of the line, not line × line-height.
  const rows = mirror.children;
  const target = rows[Math.min(line, rows.length) - 1] as HTMLElement | undefined;
  const first = rows[0] as HTMLElement | undefined;
  const lh = parseFloat(getComputedStyle(editor).lineHeight) || 20;
  if (target && first) editor.scrollTop = Math.max(0, target.offsetTop - first.offsetTop - 2 * lh);
}

// ── Editor ───────────────────────────────────────────────
let editTimer = 0;
editor.addEventListener("input", () => {
  if (playing) return;
  state.slip = null;
  state.name = "my-slip";
  markGallery();
  clearTimeout(editTimer);
  const big = sourceTooLarge(editor.value);
  if (big) {
    state.result = null;
    state.pending = false;
    drawGutter();
    tooLarge(big);
    return;
  }
  // Downloads go off at once and come back only with the new render.
  state.pending = true;
  updateProof();
  drawGutter();
  editTimer = window.setTimeout(() => {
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
  state.slip = slip;
  state.name = slip.id.replace(/^\d+-/, "");
  editor.value = slip.source;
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
  state.width = width;
  document.querySelectorAll<HTMLButtonElement>(".seg button").forEach((b) => {
    b.setAttribute("aria-checked", String(Number(b.dataset.width) === width));
  });
  if (!print) return;
  if (playing) {
    stopPlayback();
  }
  void render(editor.value, "print");
  void writeHash();
}

// ── Skip, reprint ────────────────────────────────────────
function skip() {
  if (playing) {
    finishPlayback = true;
    return;
  }
  paper.skip();
}
$("#paper").addEventListener("click", () => paper.printing && skip());
$("#skip").addEventListener("click", skip);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && (paper.printing || playing)) skip();
});
$("#reprint").addEventListener("click", () => {
  stopPlayback();
  void render(editor.value, "print");
});

// ── Playback: types the current program while the paper prints ──
const playBtn = $<HTMLButtonElement>("#playback");

/** Ends Playback and puts the full source back in the editor, unchanged. */
function stopPlayback() {
  if (!playing) return;
  playing = false;
  clearTimeout(playTimer);
  editor.value = playSource;
  drawGutter();
  updateProof();
  editor.readOnly = false;
  playBtn.textContent = "Playback";
  $("#playback-tag").hidden = true;
}

async function playback() {
  if (playing) {
    finishPlayback = true;
    return;
  }
  // Types whatever is in the editor. Only an empty editor gets the first slip.
  if (!editor.value.trim()) {
    loadSlip(SLIPS[0], "instant");
  }
  clearTimeout(editTimer);
  if (sourceTooLarge(editor.value)) return;
  const full = editor.value;
  playSource = full;
  playing = true;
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
    if (!playing) return;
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
  if (downloadable(state.result, job())) saveDownload(pngDownload(state.result, state.name));
});
$("#dl-bin").addEventListener("click", () => {
  if (downloadable(state.result, job())) saveDownload(escposDownload(state.result, state.name));
});

// ── Copy helpers ─────────────────────────────────────────
const toastEl = $("#toast");
let toastTimer = 0;
function toast(text: string) {
  toastEl.textContent = text;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), 1600);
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
const guide = getSystemPrompt({ width: 80 });
$("#guide-size").textContent = `The guide is the OpenUI system prompt for this component library, ${guide.length.toLocaleString("en-US")} characters.`;
$("#copy-guide").addEventListener("click", () => copy(getSystemPrompt({ width: state.width }), "Agent guide copied"));

// ── Share link ───────────────────────────────────────────
async function writeHash() {
  const hash = state.slip
    ? `slip=${state.slip.id}&w=${state.width}`
    : await encodeShare({ source: editor.value, width: state.width });
  history.replaceState(null, "", `#${hash}`);
}
$("#share").addEventListener("click", async () => {
  await writeHash();
  await copy(location.href, "Link copied");
});

async function readHash(): Promise<boolean> {
  const params = new URLSearchParams(location.hash.slice(1));
  // No width in the link: keep the default for this screen.
  const w = params.get("w");
  const width: PaperWidth = w === "58" ? 58 : w === "80" ? 80 : state.width;
  const id = params.get("slip");
  if (id) {
    const slip = SLIPS.find((s) => s.id === id);
    if (slip) {
      setWidth(width, false);
      loadSlip(slip, "print");
      return true;
    }
  }
  const shared = await decodeShare(location.hash);
  if (shared && "tooLarge" in shared) {
    stopPlayback();
    setWidth(shared.width, false);
    state.slip = null;
    editor.value = "";
    markGallery();
    drawGutter();
    tooLarge(shared.tooLarge);
    return true;
  }
  if (shared) {
    stopPlayback();
    setWidth(shared.width, false);
    state.slip = null;
    state.name = "shared-slip";
    editor.value = shared.source;
    markGallery();
    drawGutter();
    void render(shared.source, "print");
    return true;
  }
  return false;
}
window.addEventListener("hashchange", () => void readHash());

// ── Boot ─────────────────────────────────────────────────
applyScale();
// Phones default to 58 mm: 384 dots show whole at 1 CSS px per dot. 80 mm stays
// one tap away and pans at the same exact scale.
if (narrowScreen()) setWidth(58, false);
if (!(await readHash())) loadSlip(SLIPS[0], "print");
