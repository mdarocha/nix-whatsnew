import { expect, test } from "bun:test";
import {
  addedNotes,
  clean,
  diffText,
  fitBlocks,
  fitCommits,
  fitPatches,
  notesInPatches,
  splitBlocks,
} from "./notes.ts";

test("text that says nothing about the changes is removed", () => {
  const notes = `## New
- Purrs ([#1](https://example.org/1)) by @tom in https://example.org/1
- See [](#opt-services.cat.enable).

## New Contributors
- @felix made a change

**Full Changelog**: https://example.org/compare`;
  expect(clean(notes)).toBe(
    "## New\n- Purrs (#1)\n- See `services.cat.enable`.",
  );
});

test("the most important entries are kept with their headings, in order", () => {
  const blocks = splitBlocks(
    "# Fixes\n- A small fix.\n- Fixes CVE-2026-1.\n# Other\n- Text.\n# Breaking changes\n- Eats fish.\n- build: fixes a crash.",
  );
  expect(fitBlocks(blocks, 60)).toBe(
    "# Fixes\n- Fixes CVE-2026-1.\n# Breaking changes\n- Eats fish.\n[3 less important entries left out]",
  );
});

test("entries about what a system uses come first", () => {
  const blocks = ["- dog: barks", "- cat: purrs"];
  expect(fitBlocks(blocks, 14, /cat/)).toStartWith("- cat: purrs");
});

test("entries about other platforms come last", () => {
  const blocks = splitBlocks("## Windows\n- Security fix.\n## All\n- Purrs.");
  expect(fitBlocks(blocks, 15)).toStartWith("## All\n- Purrs.");
});

test("added notes have their heading, and mark edited ones", () => {
  const old = "# Cats\n- One entry that is long\n  and wraps.\n# Dogs\n- Bark.";
  const latest =
    "# Cats\n- One entry that is long\n  and still wraps.\n# Dogs\n- Bark.\n- Dig.";
  expect(addedNotes(old, latest)).toEqual([
    "# Cats",
    "[edited] - One entry that is long\n  and still wraps.",
    "# Dogs",
    "- Dig.",
  ]);
});

test("commits lose what is routine, and keep details that matter", () => {
  const commits = [
    "Merge branch 'cats'",
    "chore(deps): bump toys",
    "Purr\n\nNice.\n\nSigned-off-by: Tom",
    "Eat\n\nBREAKING: only fish.",
  ].map((message, index) => ({ id: String(index), message }));
  expect(fitCommits(commits, 1000)).toBe(
    "- Purr\n- Eat\n  BREAKING: only fish.",
  );
});

test("patches of files in use come first, and tests are left out", () => {
  const files = [
    { path: "a.c", patch: "+a" },
    { path: "modules/cat.nix", patch: "+cat = 1" },
    { path: "tests/a.c", patch: "+t" },
  ];
  expect(fitPatches(files, 8, new Set(["modules/cat.nix"]))).toBe(
    "--- modules/cat.nix\n+cat = 1\n[changes to 2 other files left out]",
  );
});

test("news of Home Manager says when it applies", () => {
  const entry = (condition: string, message: string) => ({
    path: "modules/misc/news/2026/12/cat.nix",
    patch: `+{\n+  condition = ${condition};\n+  message = ''\n+    ${message}\n+  '';\n+}`,
  });
  expect(
    notesInPatches([
      entry("config.programs.cat.enable", "It purrs."),
      entry("true", "A new module is available: `programs.dog`."),
    ]).trim(),
  ).toBe("- (if config.programs.cat.enable) It purrs.");
});

test("a diff has the changed lines with one before them", () => {
  expect(diffText("a\nb\nc\nd\ne", "a\nB\nc\nd\ne\nf")).toBe(
    "@@\n a\n-b\n+B\n@@\n e\n+f",
  );
  expect(diffText("a", "a")).toBe("");
});
