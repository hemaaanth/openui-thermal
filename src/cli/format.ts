import type { SlipIssue } from "../index.js";

export function formatIssue(issue: SlipIssue): string {
  return `Line ${issue.line ?? "?"}, column ${issue.column ?? "?"}: ${issue.severity}: ${issue.message}`;
}
