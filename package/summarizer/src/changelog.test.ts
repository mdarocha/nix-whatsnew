import { expect, test } from "bun:test";
import { changelogExcerpt, MAX_EXCERPT_LENGTH } from "./changelog.ts";

test.each([
  ["headings", "Intro.\n## 2.0\nNew.\n## 1.0\nOld.", "## 2.0\nNew.\n"],
  [
    "plain titles",
    "v2.0 (May)\nNew.\nV1.0 (April)\nOld.",
    "v2.0 (May)\nNew.\n",
  ],
  ["prefixed", "go2.0 (May)\nNew.\ngo1.0 (April)\nOld.", "go2.0 (May)\nNew.\n"],
  ["underscores", "# cat-2_0\nNew.\n# cat-1_0\nOld.", "# cat-2_0\nNew.\n"],
  [
    "dated headings",
    "## 2026-05-04, Version 2.0\nNew.\n## 2025-12-30, Version 1.0\nOld.",
    "## 2026-05-04, Version 2.0\nNew.\n",
  ],
  [
    "navigation first",
    "v2.0\nv1.0\n## v2.0\nNew.\n## v1.0\nOld.",
    "## v2.0\nNew.\n",
  ],
  [
    "oldest first",
    "Intro.\n## 1.0\nOld.\n## 1.5\nMiddle.\n## 2.0\nNew.\n## 3.0\nLater.",
    "## 1.0\nOld.\n## 1.5\nMiddle.\n## 2.0\nNew.\n",
  ],
])("excerpt of a page with %s", (_, page, excerpt) => {
  expect(changelogExcerpt(page, "1.0", "2.0")).toBe(excerpt);
});

test.each([
  ["a subheading", "## 2.0\nNew.\n### Upgrading from 1.0\nRun it."],
  ["a sentence", "2.0\nFixes a crash in\n1.0 and later.\nNew."],
  ["another version", "## 2.0\nNew.\n## 1.0.1\nMiddle.\n## 11.0\nOther."],
])("the old version in %s doesn't end the excerpt", (_, page) => {
  expect(changelogExcerpt(page, "1.0", "2.0")).toBe(page);
});

test("a page in an unknown format is kept whole", () => {
  const page = `v2.0\nv1.0\n${"Text. ".repeat(5_000)}`;
  expect(changelogExcerpt(page, "1.0", "2.0")).toBe(page);
});

test("a final zero can be missing", () => {
  const page = "# cat 2.52\nNew.\n# cat 2.51\nOld.";
  expect(changelogExcerpt(page, "2.51.0", "2.52.0")).toBe("# cat 2.52\nNew.\n");
});

test("a page that is too long starts at the new version", () => {
  const page = `2.0\n${"x\n".repeat(MAX_EXCERPT_LENGTH)}## 2.0\nNew.`;
  expect(changelogExcerpt(page, "1.0", "2.0")).toBe("## 2.0\nNew.");
});
