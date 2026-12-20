// Showcase slips come straight from examples/showcase/*.oui, so the page and the
// repo can never disagree about what a slip says.
const files = import.meta.glob("../../examples/showcase/*.oui", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

export type Slip = { id: string; title: string; note: string; hero: boolean; source: string };

// Short labels for the gallery. Unknown files still show, with their file name.
const META: Record<string, { title: string; note: string; hero?: boolean }> = {
  "01-email-triage": { title: "Email triage", note: "What needs you, by when", hero: true },
  "02-morning-checklist": { title: "Morning checklist", note: "Boxes for a real pen", hero: true },
  "03-gate-change": { title: "Gate change", note: "Live travel alert", hero: true },
  "04-incident": { title: "On-call page", note: "Metric, runbook, owner" },
  "05-package": { title: "Package tracking", note: "Where it is now" },
  "06-daily-metrics": { title: "Daily numbers", note: "Chart and table" },
  "07-guest-wifi": { title: "Guest Wi-Fi", note: "Scan to join" },
  "08-packing-list": { title: "Packing list", note: "Weekend away" },
  "09-standup": { title: "Standup digest", note: "Team in one glance" },
};

export const SLIPS: Slip[] = Object.entries(files)
  .map(([path, source]) => {
    const id = path.split("/").pop()!.replace(/\.oui$/, "");
    const meta = META[id] ?? { title: id.replace(/^\d+-/, "").replace(/-/g, " "), note: "" };
    return { id, title: meta.title, note: meta.note, hero: !!meta.hero, source: source.trimEnd() + "\n" };
  })
  .sort((a, b) => Number(b.hero) - Number(a.hero) || a.id.localeCompare(b.id));
