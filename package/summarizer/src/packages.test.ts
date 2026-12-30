import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { type PackageUpdate, readPackageNotes } from "./packages.ts";

const API = "https://api.github.com/repos/octo/cat";
const GITLAB = "https://gitlab.example.org/api/v4/projects/octo%2Fcat";
const DEBIAN = "https://sources.debian.org";
const NEWS = "## 2.0\n- Purrs.\n## 1.0\n- Naps.";
const LONG_NOTE = "- Purrs louder than before.".padEnd(250, " Really.");

const update: PackageUpdate = {
  name: "cat",
  old: "1.0",
  new: "2.0",
  changelog: null,
  homepage: null,
  repository: null,
  revisions: [null, null],
};

let pages: Record<string, unknown>;
let requested: string[];

beforeEach(() => {
  pages = {};
  requested = [];
  spyOn(globalThis, "fetch").mockImplementation((async (
    input: string | Request,
  ) => {
    const url = typeof input === "string" ? input : input.url;
    requested.push(url);
    const page = pages[url];
    if (page === undefined) {
      return new Response("", { status: 404 });
    }
    return page instanceof Blob
      ? new Response(page)
      : new Response(typeof page === "string" ? page : JSON.stringify(page), {
          headers: { "content-type": "text/plain" },
        });
  }) as unknown as typeof fetch);
});

afterEach(() => mock.restore());

test("releases on the forge come before anything else", async () => {
  pages[`${API}/releases?per_page=50`] = [
    { tag_name: "v2.0", body: LONG_NOTE, prerelease: false },
    { tag_name: "v2.0-rc1", body: "- Draft.", prerelease: true },
    { tag_name: "v1.5", body: "- Eats.", prerelease: false },
    { tag_name: "v1.0", body: "- Naps.", prerelease: false },
  ];
  expect(
    await readPackageNotes({
      ...update,
      homepage: "https://github.com/octo/cat",
    }),
  ).toEqual({
    releaseNotes: ["# v2.0", LONG_NOTE, "# v1.5", "- Eats."],
  });
  expect(requested.some((url) => url.includes("/compare/"))).toBeFalse();
});

test("a file on GitLab is read from the API instead of the web page", async () => {
  pages[`${GITLAB}/repository/files/docs%2FNEWS/raw?ref=v2.0`] = NEWS;
  const changelog = "https://gitlab.example.org/octo/cat/-/blob/v2.0/docs/NEWS";
  expect(await readPackageNotes({ ...update, changelog })).toMatchObject({
    releaseNotes: ["## 2.0", "- Purrs."],
  });
  expect(requested).not.toContain(changelog);
});

test("a release that only links to its notes is followed", async () => {
  const file = "blob/main/notes/2.0.md";
  pages[`${API}/releases?per_page=50`] = [
    {
      tag_name: "v2.0",
      body: `See https://github.com/octo/cat/${file}`,
      prerelease: false,
    },
  ];
  pages["https://raw.githubusercontent.com/octo/cat/main/notes/2.0.md"] =
    LONG_NOTE;
  expect(
    await readPackageNotes({
      ...update,
      repository: "https://github.com/octo/cat.git",
    }),
  ).toEqual({ releaseNotes: ["# v2.0", LONG_NOTE] });
});

test("without release notes, the changes between the tags are used", async () => {
  pages[`${API}/tags?per_page=100`] = ["v2.0", "v1.0"].map((name) => ({
    name,
    commit: { sha: name },
  }));
  pages[`${API}/compare/v1.0...v2.0?per_page=100&page=1`] = {
    total_commits: 1,
    commits: [{ sha: "1", commit: { message: "Purr" } }],
    files: [{ filename: "cat.c", patch: "+purr" }],
  };
  expect(
    await readPackageNotes({
      ...update,
      homepage: "https://github.com/octo/cat",
    }),
  ).toEqual({ commits: ["- Purr"], diff: ["--- cat.c\n+purr"] });
});

test("a GNU project has its notes in the release", async () => {
  const archive = new Bun.Archive({ "cat-2.0/NEWS": NEWS });
  pages["https://mirrors.kernel.org/gnu/cat/cat-2.0.tar.gz"] =
    await archive.blob();
  expect(
    await readPackageNotes({
      ...update,
      homepage: "https://www.gnu.org/software/cat/",
    }),
  ).toEqual({ releaseNotes: ["## 2.0", "- Purrs."] });
});

test("the kernel is described by its commits", async () => {
  const log = (...titles: string[]) =>
    titles
      .map(
        (title) =>
          `commit a1\nAuthor: Tom\nDate:   Today\n\n    ${title}\n\n    Text.\n`,
      )
      .join("\n");
  const directory = "https://cdn.kernel.org/pub/linux/kernel/v6.x";
  pages[`${directory}/ChangeLog-6.18.2`] = log("drm/radeon: Fix cat");
  pages[`${directory}/ChangeLog-6.18.3`] = log(
    "net/mlx5: Fix dog",
    "tcp: Fix toy",
  );
  const kernel = {
    ...update,
    name: "linux",
    old: "6.18.1",
    new: "6.18.3",
    homepage: "https://www.kernel.org/",
  };
  expect(await readPackageNotes(kernel)).toEqual({
    commits: ["drm/radeon: Fix cat", "net/mlx5: Fix dog", "tcp: Fix toy"].map(
      (title) => `- ${title}\n  Text.`,
    ),
  });
});

test("Debian's copy of the source helps when nothing else can be read", async () => {
  pages[`${DEBIAN}/api/src/cat/`] = {
    versions: [{ version: "1:2.0-3" }, { version: "1.0-1" }],
  };
  pages[`${DEBIAN}/api/src/cat/1:2.0-3/`] = {
    content: [{ name: "ChangeLog" }, { name: "NEWS" }],
  };
  pages[`${DEBIAN}/data/main/c/cat/1:2.0-3/NEWS`] = NEWS;
  expect(await readPackageNotes(update)).toEqual({
    releaseNotes: ["## 2.0", "- Purrs."],
  });
});

test("Debian's copy isn't used while it is older", async () => {
  pages[`${DEBIAN}/api/src/cat/`] = { versions: [{ version: "1.0-1" }] };
  expect(await readPackageNotes(update)).toBeUndefined();
});

test("Neovim's releases only say how to install it, so its news are read", async () => {
  const neovim = "https://raw.githubusercontent.com/neovim/neovim";
  pages[`${neovim}/v2.0/runtime/doc/news.txt`] = `Cats\n\n${LONG_NOTE}`;
  pages[`${neovim}/v1.0/runtime/doc/news.txt`] = "Cats\n\n- Naps.";
  const name = "neovim-unwrapped";
  const changelog = "https://github.com/neovim/neovim/releases/tag/v2.0";
  expect(await readPackageNotes({ ...update, name, changelog })).toMatchObject({
    releaseNotes: expect.arrayContaining([LONG_NOTE]),
  });
});
