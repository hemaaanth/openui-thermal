import type { RenderResult, SlipIssue } from "../index.js";

export function formatIssue(issue: SlipIssue): string {
  return `Line ${issue.line ?? "?"}, column ${issue.column ?? "?"}: ${issue.severity}: ${issue.message}`;
}

export function printIssues(result: RenderResult): SlipIssue[] {
  const issues = result.issues.filter(
    (issue) =>
      issue.severity === "error" ||
      issue.message.startsWith("Unknown component "),
  );
  const message = !result.bitmap.data.some(Boolean)
    ? "Slip has no visible ink."
    : result.escpos.length === 0
      ? "Slip has no ESC/POS bytes."
      : undefined;
  if (issues.length === 0 && message) {
    issues.push({
      severity: "error",
      message,
      line: 1,
      column: 1,
    });
  }
  return issues;
}
