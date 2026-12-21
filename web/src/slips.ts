// Showcase slips come straight from examples/showcase/*.oui, so the page and the
// repo can never disagree about what a slip says.
const files = import.meta.glob("../../examples/showcase/*.oui", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

export const GROUPS = ["Work", "Home"] as const;
export type Group = (typeof GROUPS)[number];
export type Slip = { id: string; title: string; note: string; group: Group; source: string };

// Picker labels, in picker order. A file with no entry here still shows, under
// Work, with its file name. Ids of slips kept from the first set did not change,
// so links to them still load.
const META: Record<string, { title: string; note: string; group: Group }> = {
  "01-email-triage": { title: "Email triage", note: "What needs you, by when", group: "Work" },
  "03-top-three": { title: "Top three", note: "The day in three ticks", group: "Work" },
  "06-meeting-prep": { title: "Meeting prep", note: "Goal, changes, what to ask", group: "Work" },
  "08-pr-review": { title: "PR review", note: "Read first, then check", group: "Work" },
  "04-incident": { title: "On-call incident", note: "The page and next steps", group: "Work" },
  "11-focus-block": { title: "Focus block", note: "One task, done when", group: "Work" },
  "12-standup": { title: "Standup log", note: "Shipped, today, blocked", group: "Work" },
  "02-morning-checklist": { title: "Morning checklist", note: "Boxes for a real pen", group: "Home" },
  "09-errands": { title: "Errands", note: "Tear off each stop", group: "Home" },
  "10-recipe-card": { title: "Recipe card", note: "For the kitchen counter", group: "Home" },
  "05-package": { title: "Package slip", note: "Where it is now", group: "Home" },
  "07-guest-wifi": { title: "Guest Wi-Fi", note: "Scan to join", group: "Home" },
  "13-grocery-list": { title: "Grocery list", note: "By aisle, with boxes", group: "Home" },
  "14-poem": { title: "Poem", note: "For the fridge door", group: "Home" },
  "15-affirmation": { title: "Daily affirmation", note: "One line for the day", group: "Home" },
  "16-habit-tracker": { title: "Sleep tracker", note: "The week in seven bars", group: "Home" },
  "17-weather-commute": { title: "Weather and commute", note: "Leave by, what to take", group: "Home" },
  "18-gym-card": { title: "Gym card", note: "Leave the phone behind", group: "Home" },
  "19-monthly-spend": { title: "Monthly spend", note: "Spent against the plan", group: "Home" },
};
const ORDER = Object.keys(META);
const rank = (id: string) => {
  const i = ORDER.indexOf(id);
  return i < 0 ? ORDER.length : i;
};

export const SLIPS: Slip[] = Object.entries(files)
  .map(([path, source]) => {
    const id = path.split("/").pop()!.replace(/\.oui$/, "");
    const meta = META[id] ?? { title: id.replace(/^\d+-/, "").replace(/-/g, " "), note: "", group: "Work" as Group };
    return { id, ...meta, source: source.trimEnd() + "\n" };
  })
  .sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
