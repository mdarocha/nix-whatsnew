import { expect, test } from "bun:test";
import {
  addedNotes,
  clean,
  describeCommits,
  describePatches,
  diffText,
  notesInPatches,
  outline,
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

test("entries are cut until they fit", () => {
  const entries = ["# Cats", `- ${"Purrs. ".repeat(50)}`, "- Naps."];
  expect(outline(entries, 1000)).toBe(entries.join("\n"));
  const text = outline(entries, 300);
  expect(text.length).toBeLessThan(360);
  expect(text).toStartWith("# Cats\n- Purrs. ");
  expect(text).toContain("[…]\n- Naps.\n[entries are cut");
});

test("of a long list only the titles are shown, or what they are about", () => {
  const entries = ["tail", "tail", "paw"].map(
    (area) => `- ${area}: ${"Fix it ".repeat(20)}\n  Details.`,
  );
  const titles = outline(entries, 200, 1000);
  expect(titles).toContain("- paw: Fix it");
  expect(titles).not.toContain("Details.");
  expect(outline(entries, 200)).toEndWith("about: tail (2), paw (1)]");
});

test("notes that don't fit even when cut end with how many are left", () => {
  const entries = Array.from({ length: 9 }, () => "Purr. ".repeat(30));
  expect(outline(entries, 400)).toEndWith(
    "[7 more entries, find them with search_update]",
  );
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

test("commits lose what is routine", () => {
  const commits = [
    "Merge branch 'cats'",
    "chore(deps): bump toys",
    "Purr\n\nNice.\n\nSigned-off-by: Tom",
    "Eat\n\nBREAKING: only fish.",
  ].map((message, index) => ({ id: String(index), message }));
  expect(describeCommits(commits)).toEqual([
    "- Purr\n  Nice.",
    "- Eat\n  BREAKING: only fish.",
  ]);
});

test("patches of files in use come first, and tests are left out", () => {
  const files = [
    { path: "a.c", patch: "+a" },
    { path: "modules/cat.nix", patch: "+cat = 1" },
    { path: "tests/a.c", patch: "+t" },
  ];
  expect(describePatches(files, new Set(["modules/cat.nix"]))).toEqual([
    "--- modules/cat.nix\n+cat = 1",
    "--- a.c\n+a",
  ]);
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
