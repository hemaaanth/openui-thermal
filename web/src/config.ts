export const REPO_URL = "https://github.com/hemaaanth/openui-thermal";

// The on-screen print. A thermal head prints while a stepper motor feeds the paper,
// so the strip leaves the slot in equal jumps. One jump is 48 dots (6 mm, two rows
// of text) every 1/30 s: 180 mm/s, inside the 100 to 250 mm/s real printers run at.
export const DOTS_PER_STEP = 48;
export const STEP_MS = 1000 / 30;
/** No print runs longer than this. Longer slips take bigger jumps. */
export const MAX_PRINT_MS = 1200;
// Dots per mm at 203 dpi.
export const DOTS_PER_MM = 203 / 25.4;
