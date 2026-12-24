import { MAX_EXCERPT_LENGTH } from "./changelog.ts";

const FETCH_TIMEOUT_MS = 30_000;
const COMMITS_PER_PAGE = 100;
// GitHub doesn't list more of them, and a part would misrepresent the update.
const MAX_COMMITS = 250;

const GITHUB_REPOSITORY = /^https:\/\/github\.com\/([^/]+\/[^/]+)$/;
const NIXPKGS = "nixos/nixpkgs";
const NIXPKGS_RELEASE_NOTES = [
  "nixos/doc/manual/release-notes",
  "doc/release-notes",
];
const PLACEHOLDER = "Create the first release note entry in this section!";

export interface InputUpdate {
  name: string;
  repository: string | null;
  old: string | null;
  new: string | null;
}

export interface InputNotes {
  commits?: string[];
  releaseNotes?: string;
}

interface CommitComparison {
  total_commits: number;
  commits: { commit: { message: string } }[];
}

async function readFile(
  repository: string,
  revision: string,
  path: string,
): Promise<string> {
  const response = await fetch(
    `https://raw.githubusercontent.com/${repository}/${revision}/${path}`,
    { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
  );
  return response.ok ? await response.text() : "";
}

/** Returns what was added to the release notes, which cover half a year. */
async function readReleaseNotes(
  repository: string,
  oldRevision: string,
  newRevision: string,
): Promise<string> {
  const version = await readFile(repository, newRevision, "lib/.version");
  const file = `rl-${version.trim().replace(".", "")}.section.md`;

  const notes = await Promise.all(
    NIXPKGS_RELEASE_NOTES.map(async (directory) => {
      const [before, after] = await Promise.all(
        [oldRevision, newRevision].map((revision) =>
          readFile(repository, revision, `${directory}/${file}`),
        ),
      );
      const known = new Set(before!.split("\n"));
      return after!
        .split("\n")
        .filter((line) => !known.has(line) && !line.includes(PLACEHOLDER))
        .join("\n");
    }),
  );
  return notes.join("\n").trim().slice(0, MAX_EXCERPT_LENGTH);
}

async function readCommits(
  repository: string,
  oldRevision: string,
  newRevision: string,
): Promise<string[]> {
  const token = process.env.GITHUB_TOKEN;
  const readPage = async (page: number): Promise<CommitComparison> => {
    const response = await fetch(
      `https://api.github.com/repos/${repository}/compare/${oldRevision}...${newRevision}?per_page=${COMMITS_PER_PAGE}&page=${page}`,
      {
        headers: token ? { authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      throw new Error(`GitHub answered with ${response.status}`);
    }
    return (await response.json()) as CommitComparison;
  };

  const first = await readPage(1);
  if (first.total_commits > MAX_COMMITS) {
    return [];
  }

  const pages = Math.ceil(first.total_commits / COMMITS_PER_PAGE);
  const others = await Promise.all(
    Array.from({ length: Math.max(pages - 1, 0) }, (_, index) =>
      readPage(index + 2),
    ),
  );
  return [first, ...others].flatMap(({ commits }) =>
    commits.map(({ commit }) => commit.message.split("\n", 1).join()),
  );
}

/** Reads what the repository says about an update. Empty when it can't be read. */
export async function readInputNotes(update: InputUpdate): Promise<InputNotes> {
  const repository = GITHUB_REPOSITORY.exec(update.repository ?? "")?.[1];
  if (!repository || !update.old || !update.new) {
    return {};
  }

  try {
    // Its thousands of commits say less than the changed packages and options.
    return repository.toLowerCase() === NIXPKGS
      ? {
          releaseNotes: await readReleaseNotes(
            repository,
            update.old,
            update.new,
          ),
        }
      : { commits: await readCommits(repository, update.old, update.new) };
  } catch {
    return {};
  }
}
