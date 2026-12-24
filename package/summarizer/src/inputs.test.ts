import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { readInputNotes } from "./inputs.ts";

const RAW = "https://raw.githubusercontent.com/NixOS/nixpkgs";
const COMPARE = "https://api.github.com/repos/octo/cats/compare/old...new";

let pages: Record<string, string>;

beforeEach(() => {
  pages = {};
  spyOn(globalThis, "fetch").mockImplementation((async (url: string) =>
    url in pages
      ? new Response(pages[url])
      : new Response("", { status: 404 })) as unknown as typeof fetch);
});

afterEach(() => mock.restore());

function readNotes(repository: string) {
  return readInputNotes({ name: "cats", repository, old: "old", new: "new" });
}

function commitPage(total: number, ...messages: string[]): string {
  return JSON.stringify({
    total_commits: total,
    commits: messages.map((message) => ({ commit: { message } })),
  });
}

test("nixpkgs is described by what its release notes added", async () => {
  const notes = "nixos/doc/manual/release-notes/rl-2705.section.md";
  pages = {
    [`${RAW}/new/lib/.version`]: "27.05\n",
    [`${RAW}/old/${notes}`]: "# Notes\n\n- Old entry.\n",
    [`${RAW}/new/${notes}`]: "# Notes\n\n- Old entry.\n- New entry.\n",
    [`${RAW}/new/doc/release-notes/rl-2705.section.md`]: "- New package.\n",
  };
  expect(await readNotes("https://github.com/NixOS/nixpkgs")).toEqual({
    releaseNotes: "- New entry.\n- New package.",
  });
});

test("other inputs are described by the titles of their commits", async () => {
  pages = {
    [`${COMPARE}?per_page=100&page=1`]: commitPage(101, "Purr\n\nLouder."),
    [`${COMPARE}?per_page=100&page=2`]: commitPage(101, "Nap"),
  };
  expect(await readNotes("https://github.com/octo/cats")).toEqual({
    commits: ["Purr", "Nap"],
  });
});

test("part of a long list of commits is not used", async () => {
  pages = { [`${COMPARE}?per_page=100&page=1`]: commitPage(251, "Purr") };
  expect(await readNotes("https://github.com/octo/cats")).toEqual({
    commits: [],
  });
});

test("an unreadable or unknown repository is no error", async () => {
  expect(await readNotes("https://github.com/octo/cats")).toEqual({});
  expect(await readNotes("https://example.org/cats")).toEqual({});
});
