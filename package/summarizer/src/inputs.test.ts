import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { readDependencies, readInputNotes } from "./inputs.ts";
import type { System } from "./systems.ts";

const API = "https://api.github.com/repos";
const RAW = "https://raw.githubusercontent.com";
const NIXPKGS = "NixOS/nixpkgs";
const MODULE = "nixos/modules/services/cat.nix";

const system: System = {
  name: "home",
  modules: ["services.cat"],
  options: {},
  moduleFiles: [MODULE],
  machine: null,
  closure: {},
  installed: {},
  dependencies: {},
};

let pages: Record<string, unknown>;

beforeEach(() => {
  pages = {};
  spyOn(globalThis, "fetch").mockImplementation((async (url: string) => {
    const page = pages[url];
    return page === undefined
      ? new Response("", { status: 404 })
      : new Response(typeof page === "string" ? page : JSON.stringify(page));
  }) as unknown as typeof fetch);
});

afterEach(() => mock.restore());

function readNotes(repository: string, systems = [system]) {
  const update = { name: "cats", repository, old: "old", new: "new" };
  return readInputNotes(update, systems);
}

function addNixpkgsFile(path: string, old: string, latest: string): void {
  pages[`${RAW}/${NIXPKGS}/old/${path}`] = old;
  pages[`${RAW}/${NIXPKGS}/new/${path}`] = latest;
}

test("nixpkgs is described by its new release notes and the modules in use", async () => {
  addNixpkgsFile("lib/.version", "27.05\n", "27.05\n");
  addNixpkgsFile(
    "nixos/doc/manual/release-notes/rl-2705.section.md",
    "- Old entry.\n",
    "- Old entry.\n- `services.cat` purrs.\n- `services.dog` barks.\n",
  );
  addNixpkgsFile(MODULE, "sound = 1", "sound = 2");
  for (const [revision, sha] of [
    ["old", "1"],
    ["new", "2"],
  ]) {
    pages[`${API}/${NIXPKGS}/git/trees/${revision}:nixos/modules?recursive=1`] =
      {
        tree: [
          { path: "services/cat.nix", sha },
          { path: "services/dog.nix", sha },
        ],
      };
  }

  expect(await readNotes(`https://github.com/${NIXPKGS}`)).toEqual({
    releaseNotes: ["- `services.cat` purrs.", "- `services.dog` barks."],
    diff: [`--- ${MODULE}\n@@\n \n-sound = 1\n+sound = 2`],
  });
});

test("other inputs are described by their releases, commits and changes", async () => {
  const repository = `${API}/octo/cats`;
  pages = {
    [`${repository}/compare/old...new?per_page=100&page=1`]: {
      total_commits: 101,
      commits: [{ sha: "1", commit: { message: "Purr\n\nLouder." } }],
      files: [{ filename: "cat.c", patch: "+purr" }],
    },
    [`${repository}/compare/old...new?per_page=100&page=2`]: {
      total_commits: 101,
      commits: [{ sha: "2", commit: { message: "Nap" } }],
    },
    [`${repository}/tags?per_page=100`]: [
      { name: "v2", commit: { sha: "2" } },
      { name: "v3", commit: { sha: "3" } },
    ],
    [`${repository}/releases?per_page=50`]: [
      { tag_name: "v3", body: "Not in the update.", prerelease: false },
      { tag_name: "v2", body: "- Naps.", prerelease: false },
    ],
  };
  expect(await readNotes("https://github.com/octo/cats")).toEqual({
    releaseNotes: ["# v2", "- Naps."],
    commits: ["- Purr\n  Louder.", "- Nap"],
    diff: ["--- cat.c\n+purr"],
  });
});

test("part of a long list of commits is not used", async () => {
  pages = {
    [`${API}/octo/cats/compare/old...new?per_page=100&page=1`]: {
      total_commits: 251,
      commits: [{ sha: "1", commit: { message: "Purr" } }],
    },
  };
  expect(await readNotes("https://github.com/octo/cats")).toBeUndefined();
});

test("an unreadable or unknown repository is no error", async () => {
  expect(await readNotes("https://github.com/octo/cats")).toBeUndefined();
  expect(await readNotes("https://example.org/cats")).toBeUndefined();
});

test("important libraries are described when they have one version", async () => {
  const body = "Fixes CVE-2026-1.".padEnd(300, " Upgrade now.");
  pages[`${API}/openssl/openssl/releases?per_page=50`] = [
    { tag_name: "openssl-3.5.10", body, prerelease: false },
  ];
  const closure: System["closure"] = {
    openssl: [["3.5.9"], ["3.5.10"]],
    zlib: [["1.2", "1.3"], ["1.4"]],
    toys: [["1"], ["2"]],
  };
  expect(await readDependencies([{ ...system, closure }])).toMatchObject([
    {
      name: "openssl",
      notes: { releaseNotes: ["# openssl-3.5.10", body] },
    },
  ]);
});
