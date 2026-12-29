/** Reads releases, commits and files from the APIs of GitHub, GitLab and Forgejo. */
import { fetchJson, fetchText } from "./http.ts";

const RELEASES_PER_PAGE = 50;
const TAGS_PER_PAGE = 100;
const COMMITS_PER_PAGE = 100;
// GitHub doesn't list more of them.
const MAX_COMMITS = 250;

const GITLAB_HOST =
  /^(?:gitlab\.[^/]+|salsa\.debian\.org|invent\.kde\.org|framagit\.org)$/;
const FORGEJO_HOSTS = ["codeberg.org", "gitea.com"];
const REPOSITORY = /^https:\/\/([^/]+)\/(.+?)(?:\.git)?\/?$/;
// Anything in a repository, such as a file or a release.
const INSIDE =
  /^(https:\/\/[^/]+\/.+?)(?:\/-)?\/(?:blob|raw|src\/(?:tag|branch|commit)|tree|releases|compare|commits?)(?:\/|$)/;
const FILE =
  /^(https:\/\/[^/]+\/.+?)(?:\/-)?\/(?:blob|raw|src\/(?:tag|branch|commit))\/(?:refs\/(?:tags|heads)\/)?([^/]+)\/([^?#]+)/;
const RELEASE =
  /^(https:\/\/[^/]+\/.+?)(?:\/-)?\/releases\/(?:tag\/)?([^/?#]+)/;

export interface Release {
  tag: string;
  notes: string;
}

export interface Commit {
  id: string;
  message: string;
}

export interface FileChange {
  path: string;
  /** Empty for a binary file or a change that is too long. */
  patch: string;
}

export interface Changes {
  /** Empty when there are too many. */
  commits: Commit[];
  files: FileChange[];
}

export interface Tag {
  name: string;
  commit: string;
}

/** A repository. Its methods throw when the forge refuses to answer. */
export interface Forge {
  /** Address of the repository. */
  url: string;
  releases(): Promise<Release[]>;
  tags(): Promise<Tag[]>;
  compare(oldRevision: string, newRevision: string): Promise<Changes>;
  /** Empty when there is no such file. */
  readFile(revision: string, path: string): Promise<string>;
}

let githubToken: string | undefined;

/** The token that raises GitHub's limit from 60 to 5000 requests an hour. */
function readGithubToken(): string {
  githubToken ??=
    process.env.GITHUB_TOKEN ||
    process.env.GH_TOKEN ||
    (Bun.which("gh")
      ? Bun.spawnSync(["gh", "auth", "token", "--hostname", "github.com"], {
          stderr: "ignore",
        })
          .stdout.toString()
          .trim()
      : "");
  return githubToken;
}

export function githubHeaders(): Record<string, string> {
  const token = readGithubToken();
  return token ? { authorization: `Bearer ${token}` } : {};
}

interface GithubComparison {
  total_commits: number;
  commits: { sha: string; commit: { message: string } }[];
  files?: { filename: string; patch?: string }[];
}

function github(url: string, name: string): Forge {
  const api = <T>(path: string) =>
    fetchJson<T>(
      `https://api.github.com/repos/${name}/${path}`,
      githubHeaders(),
    );

  return {
    url,
    async releases() {
      const releases = await api<
        { tag_name: string; body: string | null; prerelease: boolean }[]
      >(`releases?per_page=${RELEASES_PER_PAGE}`);
      return releases
        .filter(({ prerelease }) => !prerelease)
        .map(({ tag_name, body }) => ({ tag: tag_name, notes: body ?? "" }));
    },
    async tags() {
      const tags = await api<{ name: string; commit: { sha: string } }[]>(
        `tags?per_page=${TAGS_PER_PAGE}`,
      );
      return tags.map((tag) => ({ name: tag.name, commit: tag.commit.sha }));
    },
    async compare(oldRevision, newRevision) {
      const page = (number: number) =>
        api<GithubComparison>(
          `compare/${encodeURIComponent(oldRevision)}...${encodeURIComponent(newRevision)}?per_page=${COMMITS_PER_PAGE}&page=${number}`,
        );
      const first = await page(1);
      const pages =
        first.total_commits > MAX_COMMITS
          ? 0
          : Math.ceil(first.total_commits / COMMITS_PER_PAGE);
      const others = await Promise.all(
        Array.from({ length: Math.max(pages - 1, 0) }, (_, index) =>
          page(index + 2),
        ),
      );
      return {
        commits: (pages ? [first, ...others] : []).flatMap(({ commits }) =>
          commits.map(({ sha, commit }) => ({
            id: sha,
            message: commit.message,
          })),
        ),
        files: (first.files ?? []).map(({ filename, patch }) => ({
          path: filename,
          patch: patch ?? "",
        })),
      };
    },
    // Doesn't count towards the limit of the API.
    readFile: (revision, path) =>
      fetchText(
        `https://raw.githubusercontent.com/${name}/${revision}/${path}`,
        githubHeaders(),
      ),
  };
}

function gitlab(url: string, host: string, name: string): Forge {
  const project = `https://${host}/api/v4/projects/${encodeURIComponent(name)}`;

  return {
    url,
    async releases() {
      const releases = await fetchJson<
        { tag_name: string; description: string | null }[]
      >(`${project}/releases?per_page=${RELEASES_PER_PAGE}`);
      return releases.map(({ tag_name, description }) => ({
        tag: tag_name,
        notes: description ?? "",
      }));
    },
    async tags() {
      const tags = await fetchJson<{ name: string; commit: { id: string } }[]>(
        `${project}/repository/tags?per_page=${TAGS_PER_PAGE}`,
      );
      return tags.map((tag) => ({ name: tag.name, commit: tag.commit.id }));
    },
    async compare(oldRevision, newRevision) {
      const { commits, diffs } = await fetchJson<{
        commits: Commit[];
        diffs: { new_path: string; diff: string }[];
      }>(
        `${project}/repository/compare?from=${encodeURIComponent(oldRevision)}&to=${encodeURIComponent(newRevision)}`,
      );
      return {
        commits: commits.length > MAX_COMMITS ? [] : commits,
        files: diffs.map(({ new_path, diff }) => ({
          path: new_path,
          patch: diff,
        })),
      };
    },
    // The web page can be behind a check for bots when the API isn't.
    readFile: (revision, path) =>
      fetchText(
        `${project}/repository/files/${encodeURIComponent(path)}/raw?ref=${encodeURIComponent(revision)}`,
      ),
  };
}

function forgejo(url: string, host: string, name: string): Forge {
  const api = `https://${host}/api/v1/repos/${name}`;

  return {
    url,
    async releases() {
      const releases = await fetchJson<
        { tag_name: string; body: string; prerelease: boolean }[]
      >(`${api}/releases?limit=${RELEASES_PER_PAGE}`);
      return releases
        .filter(({ prerelease }) => !prerelease)
        .map(({ tag_name, body }) => ({ tag: tag_name, notes: body }));
    },
    async tags() {
      const tags = await fetchJson<{ name: string; commit: { sha: string } }[]>(
        `${api}/tags?limit=${TAGS_PER_PAGE}`,
      );
      return tags.map((tag) => ({ name: tag.name, commit: tag.commit.sha }));
    },
    async compare(oldRevision, newRevision) {
      const range = `${encodeURIComponent(oldRevision)}...${encodeURIComponent(newRevision)}`;
      const [{ commits, total_commits }, diff] = await Promise.all([
        fetchJson<{
          total_commits: number;
          commits: { sha: string; commit: { message: string } }[];
        }>(`${api}/compare/${range}`),
        fetchText(`${url}/compare/${range}.diff`),
      ]);
      return {
        commits:
          total_commits > MAX_COMMITS
            ? []
            : commits.map(({ sha, commit }) => ({
                id: sha,
                message: commit.message,
              })),
        files: splitDiff(diff),
      };
    },
    readFile: (revision, path) =>
      fetchText(`${api}/raw/${path}?ref=${encodeURIComponent(revision)}`),
  };
}

/** Splits the output of `git diff` into its files. */
export function splitDiff(diff: string): FileChange[] {
  return diff
    .split(/^diff --git /m)
    .slice(1)
    .map((part) => {
      const start = part.search(/^@@/m);
      return {
        path: / b\/(.+)$/m.exec(part)?.[1] ?? "",
        patch: start < 0 ? "" : part.slice(start),
      };
    });
}

/** Returns the repository of an address on a known forge, which can also lead to something inside it. */
export function openForge(address: string | null): Forge | undefined {
  const url = INSIDE.exec(address ?? "")?.[1] ?? address ?? "";
  const [, host, name] = REPOSITORY.exec(url) ?? [];
  if (!host || !name?.includes("/")) {
    return undefined;
  }

  const base = `https://${host}/${name}`;
  if (host === "github.com") {
    return name.split("/").length === 2 ? github(base, name) : undefined;
  }
  if (GITLAB_HOST.test(host)) {
    return gitlab(base, host, name);
  }
  return FORGEJO_HOSTS.includes(host) ? forgejo(base, host, name) : undefined;
}

/** Splits the address of a file in a repository. */
export function parseFileAddress(
  address: string,
): { revision: string; path: string } | undefined {
  const [, , revision, path] = FILE.exec(address) ?? [];
  return revision && path ? { revision, path } : undefined;
}

/** Returns the tag that the address of a release or of a file names. */
export function addressRevision(address: string): string | undefined {
  const tag = RELEASE.exec(address)?.[2];
  return tag ? decodeURIComponent(tag) : parseFileAddress(address)?.revision;
}
