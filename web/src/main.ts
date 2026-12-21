import { renderSlip, type RenderResult, type PaperWidth } from "../../src/index";
import { HEADLINE, PITCH, REPO_URL } from "./config";
import { Paper } from "./paper";
import { GROUPS, SLIPS, type Slip } from "./slips";
import { encodeShare, readLink } from "./share";
import { guideFor, guideSizeText } from "./guide";
import { escposDownload, extraBlockers, pngDownload, saveDownload } from "./downloads";
import { MAX_SOURCE_CHARS, normalizeNewlines, sourceTooLarge } from "./limits";
import { PrintJob } from "./job";
import { INSTALL, SETUP, type AgentSnippet } from "./agent";
import { editorRows } from "./highlight";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};

// ── Static text ──────────────────────────────────────────
$("#headline").textContent = HEADLINE;
$("#pitch").textContent = PITCH;
($("#repo-link") as HTMLAnchorElement).href = REPO_URL;
($("#docs-link") as HTMLAnchorElement).href = `${REPO_URL}/blob/main/docs/agents.md`;

// ── State ────────────────────────────────────────────────
const state = {
  slip: null as Slip | null,
  /** The render on the paper. While editing it can be an older good print. */
  shown: null as RenderResult | null,
  name: "slip",
  /** The current source cannot print. */
  bad: false,
};
/** Source, width and the last render. Downloads come only from job.download(). */
const job = new PrintJob();

const machine = $("#machine");
const stage = $("#stage");
/** The paper's scroller. The printer is outside it and stays put. */
const chute = $("#chute");
// The wheel over the printer still scrolls the paper under it.
stage.addEventListener(
  "wheel",
  (e) => {
    if (!chute.contains(e.target as Node)) chute.scrollTop += e.deltaY;
  },
  { passive: true },
);
const paper = new Paper(machine);
const editor = $<HTMLTextAreaElement>("#source");
editor.maxLength = MAX_SOURCE_CHARS;
const editorBox = $("#editor");
const linesEl = $("#lines");
const issuesEl = $("#issues");
const statusEl = $("#status");

// ── Touch feedback ───────────────────────────────────────
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** A short buzz where the device has one. Never needed to use the page. */
function haptic(ms: number) {
  if (still()) return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    // No vibration here. The press states on screen carry the feedback.
  }
}

function setLed() {
  machine.dataset.led = paper.printing ? "busy" : state.bad ? "error" : "ready";
}
paper.onState = (now, was) => {
  setLed();
  if (now === "printing") haptic(8);
  if (now === "hanging" && was === "printing") haptic(12);
};

// ── Fit ──────────────────────────────────────────────────
// The stage is the only thing that changes size, and only when the window does.
function refit() {
  paper.fit(stage.clientWidth, window.devicePixelRatio || 1, job.width);
}
let lastDpr = window.devicePixelRatio;
new ResizeObserver(refit).observe(stage);
setInterval(() => {
  if (window.devicePixelRatio !== lastDpr) {
    lastDpr = window.devicePixelRatio;
    refit();
  }
}, 1000);

// ── Rendering ────────────────────────────────────────────
let renderSeq = 0;
async function render(raw: string, mode: "print" | "instant") {
  const seq = ++renderSeq;
  const width = job.width;
  const source = normalizeNewlines(raw);
  const big = sourceTooLarge(source);
  if (big) {
    refuse(big);
    return null;
  }
  const result = await renderSlip(source, { width });
  if (seq !== renderSeq) return null;
  job.rendered(source, width, result);
  const issues = [...result.issues, ...extraBlockers(result)];
  const printable = result.ok && !issues.some((i) => i.severity === "error");
  // While editing, a broken program keeps the last good print on the paper
  // (dimmed). Downloads are off: they only ever come from job.download(),
  // the render of the current source.
  const keep = !printable && mode === "instant" && state.shown !== null && state.shown.width === width;
  machine.classList.toggle("stale", keep);
  showIssues(issues);
  updateExports();
  if (keep) return result;
  if (!printable) {
    // A real printer prints nothing for a program it refuses. So does this one.
    state.shown = null;
    paper.clear();
    refit();
    showPrinterWidth(width);
    if (mode === "print") {
      const first = issues.find((i) => i.severity === "error");
      toast(first ? `Not printed. ${first.message}` : "Not printed. The program has errors.", 5000);
    }
    return result;
  }
  state.shown = result;
  // A new print starts at the slot. Only the paper scrolls back; the printer does not move.
  if (mode === "print") chute.scrollTop = 0;
  paper.show(result.bitmap, width, mode);
  showPrinterWidth(width);
  // A clean print answers a refused link: its toast is no longer news.
  hideRefusalToast();
  return result;
}

/** The printer's model label. */
function showPrinterWidth(width: PaperWidth) {
  $("#printer-name").textContent = `OT-${width} · 203 dpi`;
}

/** Shows why a source or link was not loaded. Nothing is rendered or offered for it. */
function refuse(message: string) {
  renderSeq++;
  // Drop the last render: its bytes belong to a source that is no longer here.
  job.reject(sourceTooLarge(editor.value) ? "" : editor.value);
  machine.classList.toggle("stale", state.shown !== null);
  showIssues([{ severity: "error", message, line: 0, column: 0 }]);
  updateExports();
}

/**
 * PNG and .bin are offered only for the latest render of the current source,
 * and only when the CLI would print it too (see downloadable()).
 */
function updateExports() {
  const ok = job.download();
  for (const id of ["#dl-png", "#dl-bin"]) ($(id) as HTMLButtonElement).disabled = !ok;
}

// ── Program view ─────────────────────────────────────────
// The textarea holds the text and the caret. Under it, one row per source line
// carries the line number, the colours and the error marks. Both wrap the same
// way, so a number always sits beside its own line.
let issueLines = new Map<number, "bad" | "warn">();
function drawLines() {
  const view = editorRows(editor.value);
  if (view.plain) {
    // Over the limits: plain text, still there to read and to cut down.
    // A last empty line needs something in it to get its height.
    linesEl.replaceChildren(el("div", "plain", view.text.endsWith("\n") || !view.text ? `${view.text}\u200b` : view.text));
    return;
  }
  const rows = view.rows.map((tokens, i) => {
    const row = el("div", issueLines.get(i + 1) ?? "");
    if (!tokens.length) row.textContent = "\u200b";
    for (const [kind, text] of tokens) {
      if (kind === "text") row.append(text);
      else row.append(el("span", `t-${kind}`, text));
    }
    return row;
  });
  linesEl.replaceChildren(...rows);
}

function showIssues(issues: RenderResult["issues"]) {
  issuesEl.replaceChildren();
  issueLines = new Map();
  for (const i of issues) {
    if (i.line) issueLines.set(i.line, i.severity === "error" ? "bad" : (issueLines.get(i.line) ?? "warn"));
    const li = el("li", i.severity);
    const row = el("button", "issue");
    row.type = "button";
    row.append(el("span", "pos", i.line ? `L${i.line}` : "Slip"), el("span", "msg", i.message));
    if (i.line) row.addEventListener("click", () => jumpTo(i.line, i.column));
    else row.disabled = true;
    li.append(row);
    issuesEl.append(li);
  }
  const errors = issues.filter((i) => i.severity === "error").length;
  const warns = issues.length - errors;
  state.bad = errors > 0;
  statusEl.className = "status " + (errors ? "bad" : warns ? "warn" : "ok");
  statusEl.textContent = errors
    ? `${errors} error${errors > 1 ? "s" : ""}`
    : warns
      ? `${warns} warning${warns > 1 ? "s" : ""}`
      : "Prints clean";
  // The list lies over the foot of the editor. The editor keeps that much spare
  // scroll room, so the last line can always be read. Nothing moves.
  editorBox.style.setProperty("--issues-h", `${issuesEl.offsetHeight}px`);
  setLed();
  drawLines();
}

function jumpTo(line?: number, column?: number) {
  if (!line) return;
  const lines = editor.value.split("\n");
  let at = 0;
  for (let i = 0; i < line - 1 && i < lines.length; i++) at += lines[i].length + 1;
  const col = Math.max(0, (column ?? 1) - 1);
  at += col;
  editor.focus({ preventScroll: true });
  editor.setSelectionRange(at, at);
  const row = linesEl.children[Math.min(line, linesEl.children.length) - 1] as HTMLElement | undefined;
  if (!row) return;
  // A long line wraps over many rows of text. Scroll to the row the column is on, not to the line's first.
  const top = (charTop(row, col) ?? row.getBoundingClientRect().top) - editorBox.getBoundingClientRect().top;
  editorBox.scrollTop = Math.max(0, editorBox.scrollTop + top - 48);
}
/** Viewport y of the character at `col` in a drawn source line. Past the end: of its last character. */
function charTop(row: HTMLElement, col: number): number | null {
  const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let left = col;
  let top: number | null = null;
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    if (!node.length) continue;
    const at = Math.min(left, node.length - 1);
    range.setStart(node, at);
    range.setEnd(node, at + 1);
    const rects = range.getClientRects();
    if (rects.length) top = rects[rects.length - 1].top;
    if (left < node.length) break;
    left -= node.length;
  }
  return top;
}

// ── Editor ───────────────────────────────────────────────
let editTimer = 0;
editor.addEventListener("input", () => {
  state.slip = null;
  state.name = "my-slip";
  markGallery();
  clearTimeout(editTimer);
  const big = sourceTooLarge(editor.value);
  if (big) {
    refuse(big);
    return;
  }
  // Downloads go off at once and come back only with the new render.
  const ticket = job.edit(editor.value);
  updateExports();
  drawLines();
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
    toast(`Paste refused. ${big}`, 4000);
  }
});
// Tab is not captured: it moves focus out of the editor, as everywhere else.

// ── Slips ────────────────────────────────────────────────
const list = $("#gallery-list");
for (const group of GROUPS) {
  const box = el("div", "group");
  const ul = el("ul");
  for (const slip of SLIPS.filter((s) => s.group === group)) {
    const b = el("button", "slip-btn");
    b.type = "button";
    b.dataset.id = slip.id;
    b.title = slip.note;
    const title = el("span", "t", slip.title);
    // The style sheet reserves the bold width from this, so the current mark moves nothing.
    title.dataset.t = slip.title;
    b.append(title, el("span", "n", slip.note));
    b.addEventListener("click", () => pickSlip(slip));
    const li = el("li");
    li.append(b);
    ul.append(li);
  }
  box.append(el("h2", "group-label", group), ul);
  list.append(box);
}

function markGallery() {
  list.querySelectorAll<HTMLButtonElement>(".slip-btn").forEach((b) => {
    b.setAttribute("aria-current", String(b.dataset.id === state.slip?.id));
  });
  $("#editor-label").textContent = state.slip ? `${state.slip.id}.oui` : "OpenUI Lang";
}

let pickTimer = 0;
function pickSlip(slip: Slip) {
  haptic(6);
  clearTimeout(pickTimer);
  // On a phone the list is a sheet over the printer. Let it leave first, so the print is seen.
  const wait = closeSheet() && !still() ? 200 : 0;
  if (!wait) return loadSlip(slip, "print");
  loadSlip(slip, "instant", false);
  pickTimer = window.setTimeout(() => void print(), wait);
}

function loadSlip(slip: Slip, mode: "print" | "instant", draw = true) {
  clearTimeout(editTimer);
  clearTimeout(pickTimer);
  hideRefusalToast();
  state.slip = slip;
  state.name = slip.id.replace(/^\d+-/, "");
  editor.value = slip.source;
  job.setSource(slip.source);
  editorBox.scrollTop = 0;
  markGallery();
  drawLines();
  updateExports();
  if (draw) void render(slip.source, mode);
  void writeHash();
}

// ── Paper width ──────────────────────────────────────────
const widthButtons = document.querySelectorAll<HTMLButtonElement>("button[data-width]");
widthButtons.forEach((b) => {
  b.addEventListener("click", () => {
    const width = Number(b.dataset.width) as PaperWidth;
    if (width === job.width) return;
    haptic(6);
    setWidth(width, true);
  });
});
function setWidth(width: PaperWidth, andPrint: boolean) {
  job.setWidth(width);
  updateExports();
  showGuideSize();
  widthButtons.forEach((b) => b.setAttribute("aria-checked", String(Number(b.dataset.width) === width)));
  if (!andPrint) {
    refit();
    return;
  }
  void print();
}

// ── Print, skip, tear ────────────────────────────────────
async function print() {
  clearTimeout(editTimer);
  clearTimeout(pickTimer);
  await render(editor.value, "print");
  void writeHash();
}
$("#reprint").addEventListener("click", () => void print());
$("#dock-print").addEventListener("click", () => {
  closeSheet();
  void print();
});

/** The slip itself: press while it prints to finish at once, press when it hangs to tear it off. */
function pressSlip() {
  if (paper.printing) {
    paper.skip();
    return;
  }
  if (!paper.tear()) return;
  haptic(16);
  state.shown = null;
  machine.classList.remove("stale");
}
$("#paper").addEventListener("click", pressSlip);
$("#paper").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  e.preventDefault();
  pressSlip();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!closeSheet() && paper.printing) paper.skip();
  } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    void print();
  }
});

// ── Save ─────────────────────────────────────────────────
// The click checks again: a disabled state can lag one frame behind an edit.
$("#dl-png").addEventListener("click", () => {
  const r = job.download();
  if (r) saveDownload(pngDownload(r, state.name));
});
$("#dl-bin").addEventListener("click", () => {
  const r = job.download();
  if (r) saveDownload(escposDownload(r, state.name));
});

// ── Toast ────────────────────────────────────────────────
// Only for things that went wrong. It lies over the stage and takes no room.
const toastEl = $("#toast");
let toastTimer = 0;
/** True while the toast shows why a link was refused. */
let refusalToast = false;
function toast(text: string, ms = 2400, refusal = false) {
  toastEl.textContent = text;
  toastEl.classList.add("show");
  refusalToast = refusal;
  clearTimeout(toastTimer);
  // A refused link stays until a clean print or a tap. Other notes time out.
  if (!refusal) toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), ms);
}
function hideToast() {
  refusalToast = false;
  clearTimeout(toastTimer);
  toastEl.classList.remove("show");
}
function hideRefusalToast() {
  if (refusalToast) hideToast();
}
toastEl.addEventListener("click", hideToast);

// ── Copy ─────────────────────────────────────────────────
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = document.createElement("textarea");
    t.value = text;
    t.style.position = "fixed";
    t.style.opacity = "0";
    document.body.append(t);
    t.select();
    document.execCommand("copy");
    t.remove();
  }
}
const flashTimers = new WeakMap<HTMLButtonElement, number>();
/** Copies, then the button itself says so for a moment. Its width is held, so nothing moves. */
async function copyFrom(btn: HTMLButtonElement, text: string) {
  await copyText(text);
  haptic(6);
  const label = btn.dataset.label ?? (btn.dataset.label = btn.textContent ?? "");
  btn.style.minWidth = `${btn.offsetWidth}px`;
  btn.textContent = "Copied";
  btn.classList.add("done");
  clearTimeout(flashTimers.get(btn));
  flashTimers.set(
    btn,
    window.setTimeout(() => {
      btn.textContent = label;
      btn.classList.remove("done");
    }, 1400),
  );
}

// ── Agent setup ──────────────────────────────────────────
function snippetBlock(s: AgentSnippet) {
  const box = el("div", "snippet");
  box.dataset.id = s.id;
  if (s.shell) box.dataset.shell = "";
  const btn = el("button", "copy", "Copy");
  btn.type = "button";
  btn.setAttribute("aria-label", `Copy ${s.label} snippet`);
  btn.addEventListener("click", () => void copyFrom(btn, s.text));
  // The button floats inside the block, so long lines wrap around it and use the full width below.
  const pre = el("pre");
  // Lines break between arguments, not inside one: "openui-thermal" stays whole,
  // and a shell flag stays with the word before it ("install -g"), so it never sits alone on a line.
  const code = el("code");
  const unit = s.shell ? /(\S+ -{1,2}[\w-]*(?= )|\S+)/ : /(\S+)/;
  for (const part of s.text.split(unit)) {
    if (part.length > 0 && part.length <= 40 && /\S/.test(part)) code.append(el("span", "arg", part));
    else code.append(part);
  }
  pre.append(btn, code);
  box.append(pre);
  return box;
}
$("#snippet-install").append(snippetBlock(INSTALL));
$("#install-hint").textContent = INSTALL.hint;
const agentPick = $("#agent-pick");
// One setup snippet shows at a time, at its own height.
for (const s of SETUP) {
  $("#snippet-setup").append(snippetBlock(s));
  const b = el("button", "", s.label);
  b.type = "button";
  b.setAttribute("role", "radio");
  b.dataset.agent = s.id;
  b.addEventListener("click", () => {
    haptic(6);
    pickAgent(s.id);
  });
  agentPick.append(b);
}
function pickAgent(id: string) {
  const chosen = SETUP.find((s) => s.id === id) ?? SETUP[0];
  agentPick.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.agent === chosen.id)));
  $("#snippet-setup")
    .querySelectorAll<HTMLElement>(".snippet")
    .forEach((box) => {
      const on = box.dataset.id === chosen.id;
      box.toggleAttribute("data-on", on);
      box.inert = !on;
    });
  $("#agent-hint").textContent = chosen.hint;
}
pickAgent(SETUP[0].id);

/** The size shown is the size of the guide Copy puts on the clipboard: the one for the current width. */
function showGuideSize() {
  $("#guide-size").textContent = guideSizeText(job.width);
}
showGuideSize();
const guideBtn = $<HTMLButtonElement>("#copy-guide");
guideBtn.addEventListener("click", () => void copyFrom(guideBtn, guideFor(job.width)));

// ── Tabs (desktop) and sheets (phone) ────────────────────
const tabs = document.querySelectorAll<HTMLButtonElement>(".tabs [data-tab]");
tabs.forEach((b) => {
  b.addEventListener("click", () => {
    document.body.dataset.tab = b.dataset.tab;
    tabs.forEach((t) => t.setAttribute("aria-selected", String(t === b)));
  });
});

const dockButtons = document.querySelectorAll<HTMLButtonElement>(".dock [data-sheet]");
/** What an open sheet covers. Not reachable by Tab or by a screen reader while it is covered. */
const covered = [$(".topbar"), stage];
const sheetPanel = (name?: string) => (name ? document.getElementById(`panel-${name}`) : null);
function openSheet(name: string) {
  document.body.dataset.sheet = name;
  dockButtons.forEach((b) => b.setAttribute("aria-expanded", String(b.dataset.sheet === name)));
  for (const node of covered) node.inert = true;
  // Focus goes into the sheet, so Tab starts at its first control.
  const panel = sheetPanel(name);
  if (panel) {
    panel.tabIndex = -1;
    panel.focus({ preventScroll: true });
  }
}
/** Returns true when a sheet was open. */
function closeSheet(): boolean {
  const name = document.body.dataset.sheet;
  if (!name) return false;
  const panel = sheetPanel(name);
  const active = document.activeElement;
  const inside = !active || active === document.body || !!panel?.contains(active);
  delete document.body.dataset.sheet;
  dockButtons.forEach((b) => b.setAttribute("aria-expanded", "false"));
  for (const node of covered) node.inert = false;
  // Focus goes back to the button that opened the sheet.
  if (inside) [...dockButtons].find((b) => b.dataset.sheet === name)?.focus({ preventScroll: true });
  return true;
}
// A window made wide enough for the three columns has no sheets.
matchMedia("(min-width: 1180px)").addEventListener("change", (e) => {
  if (e.matches) closeSheet();
});
dockButtons.forEach((b) => {
  b.addEventListener("click", () => {
    haptic(6);
    if (document.body.dataset.sheet === b.dataset.sheet) closeSheet();
    else openSheet(b.dataset.sheet!);
  });
});
$("#scrim").addEventListener("click", closeSheet);

// Drag a sheet down by its grip to put it away. It follows the finger.
document.querySelectorAll<HTMLElement>("[data-grip]").forEach((grip) => {
  const sheet = grip.closest(".panel") as HTMLElement;
  let from = 0;
  let pulled = 0;
  let last = 0;
  let speed = 0;
  grip.addEventListener("pointerdown", (e) => {
    from = last = e.clientY;
    pulled = speed = 0;
    grip.setPointerCapture(e.pointerId);
    sheet.classList.add("dragging");
  });
  grip.addEventListener("pointermove", (e) => {
    if (!sheet.classList.contains("dragging")) return;
    speed = e.clientY - last;
    last = e.clientY;
    pulled = Math.max(0, e.clientY - from);
    sheet.style.setProperty("--drag", `${pulled}px`);
  });
  const end = () => {
    if (!sheet.classList.contains("dragging")) return;
    sheet.classList.remove("dragging");
    sheet.style.removeProperty("--drag");
    // A tap, a long pull or a quick flick down all put the sheet away.
    if (pulled < 4 || pulled > 90 || speed > 8) closeSheet();
  };
  grip.addEventListener("pointerup", end);
  grip.addEventListener("pointercancel", end);
});

// The on-screen keyboard: the open sheet rides above it, where the browser does not already resize the page.
const vv = window.visualViewport;
if (vv) {
  const lift = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty("--kb", `${Math.round(kb)}px`);
  };
  vv.addEventListener("resize", lift);
  vv.addEventListener("scroll", lift);
}

// ── Share link ───────────────────────────────────────────
async function writeHash() {
  const hash = state.slip
    ? `slip=${state.slip.id}&w=${job.width}`
    : await encodeShare({ source: job.source, width: job.width });
  history.replaceState(null, "", `#${hash}`);
}
const shareBtn = $<HTMLButtonElement>("#share");
shareBtn.addEventListener("click", async () => {
  await writeHash();
  await copyFrom(shareBtn, location.href);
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
  clearTimeout(editTimer);
  clearTimeout(pickTimer);
  hideRefusalToast();
  setWidth(link.width, false);
  state.slip = null;
  state.name = "shared-slip";
  editor.value = link.source;
  job.setSource(link.source);
  markGallery();
  drawLines();
  void render(link.source, "print");
  return true;
}
/** A link that loads nothing: empty editor, the link's width, the reason in the issue list, no downloads. */
function rejectLink(message: string, width: PaperWidth) {
  // A keystroke or a picked slip just before the link must not render or rewrite the URL after it.
  clearTimeout(editTimer);
  clearTimeout(pickTimer);
  // Nothing printed for this link. An older slip must not hang there as if it had.
  state.shown = null;
  paper.clear();
  setWidth(width, false);
  state.slip = null;
  state.name = "my-slip";
  editor.value = "";
  markGallery();
  showPrinterWidth(width);
  refuse(message);
  // The issue list is inside a sheet on a phone; say it where the visitor is looking too.
  toast(message, 0, true);
}
window.addEventListener("hashchange", () => void readHash());

// ── Boot ─────────────────────────────────────────────────
refit();
// Phones default to 58 mm: the whole strip shows, blank margins included.
// 80 mm stays one tap away.
if (stage.clientWidth < 600) setWidth(58, false);
if (!(await readHash())) loadSlip(SLIPS[0], "print");
