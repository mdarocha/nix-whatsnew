import { expect, test } from "bun:test";
import { changelogExcerpt, MAX_EXCERPT_LENGTH } from "./changelog.ts";

test("excerpt prefers headings to navigation", () => {
  const page = "v2.0\nv1.0\n## v2.0\nNew.\n## v1.0\nOld.";
  expect(changelogExcerpt(page, "1.0", "2.0")).toBe("## v2.0\nNew.\n");
});

test("excerpt of a page without the version is its start", () => {
  const page = "x".repeat(MAX_EXCERPT_LENGTH + 1);
  expect(changelogExcerpt(page, "1.0", "2.0")).toHaveLength(MAX_EXCERPT_LENGTH);
});
