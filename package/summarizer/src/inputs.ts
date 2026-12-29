/** Collects what is known about the update of a flake input: release notes first, then the changes to its files. */
import {
  type FileChange,
  type Forge,
  githubHeaders,
  openForge,
} from "./forge.ts";
import { fetchJson } from "./http.ts";
import { NOTABLE_DEPENDENCIES } from "./known.ts";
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
import {
  type Budget,
  type PackageNotes,
  readPackageNotes,
} from "./packages.ts";
import { type System, unusedModuleCheck } from "./systems.ts";

const NIXPKGS = "https://github.com/NixOS/nixpkgs";
const NIXPKGS_NOTES = ["nixos/doc/manual/release-notes", "doc/release-notes"];
const NIXPKGS_MODULES = "nixos/modules";
const DEPENDENCY_BUDGET: Budget = { notes: 1200, commits: 600, patches: 0 };

export interface InputUpdate {
  name: string;
  repository: string | null;
  old: string | null;
  new: string | null;
}

export interface InputNotes {
  releaseNotes?: string;
  commits?: string;
  /** Changes to the files that declare the modules a system uses, or else to any source file. */
  diff?: string;
  /** Packages that moved to another major version. */
  majorUpdates?: string[];
}

/** An update of a library, which reaches the systems with nixpkgs. */
export interface DependencyUpdate extends PackageNotes {
  dependency: string;
  old: string;
  new: string;
}

/** Returns what was added to the release notes, which cover half a year. */
async function readNixpkgsNotes(
  forge: Forge,
  oldRevision: string,
  newRevision: string,
): Promise<string[]> {
  const versions = await Promise.all(
    [oldRevision, newRevision].map((revision) =>
      forge.readFile(revision, "lib/.version"),
    ),
  );
  const files = [...new Set(versions)].flatMap((version) =>
    NIXPKGS_NOTES.map(
      (directory) =>
        `${directory}/rl-${version.trim().replace(".", "")}.section.md`,
    ),
  );
  const added = await Promise.all(
    files.map(async (file) => {
      const [before, after] = await Promise.all(
        [oldRevision, newRevision].map((revision) =>
          forge.readFile(revision, file),
        ),
      );
      return addedNotes(clean(before!), clean(after!));
    }),
  );
  return added.flat();
}

/** Compares the modules in use. GitHub can't compare the thousands of commits between two versions of nixpkgs. */
async function readModuleChanges(
  forge: Forge,
  oldRevision: string,
  newRevision: string,
  used: ReadonlySet<string>,
): Promise<FileChange[]> {
  const [before, after] = await Promise.all(
    [oldRevision, newRevision].map(async (revision) => {
      const { tree } = await fetchJson<{
        tree: { path: string; sha: string }[];
      }>(
        `https://api.github.com/repos/NixOS/nixpkgs/git/trees/${revision}:${NIXPKGS_MODULES}?recursive=1`,
        githubHeaders(),
      );
      return new Map(
        tree.map(({ path, sha }) => [`${NIXPKGS_MODULES}/${path}`, sha]),
      );
    }),
  );
  const changed = [...used].filter(
    (path) => before!.has(path) && before!.get(path) !== after!.get(path),
  );
  return Promise.all(
    changed.map(async (path) => {
      const [old, latest] = await Promise.all(
        [oldRevision, newRevision].map((revision) =>
          forge.readFile(revision, path),
        ),
      );
      return { path, patch: diffText(old!, latest!) };
    }),
  );
}

/** Merges the packages that changed somewhere in the systems, when they had one version before and after. */
function singleUpdates(systems: System[]): Map<string, [string, string]> {
  return new Map(
    systems
      .flatMap(({ closure }) => Object.entries(closure))
      .filter(([, [old, latest]]) => old.length === 1 && latest.length === 1)
      .map(([name, [old, latest]]) => [name, [old[0]!, latest[0]!]]),
  );
}

/** Reads about the libraries that much of a system depends on. */
export async function readDependencies(
  systems: System[],
): Promise<DependencyUpdate[]> {
  const notable = [...singleUpdates(systems)].filter(([name]) =>
    NOTABLE_DEPENDENCIES.has(name),
  );
  const described = await Promise.all(
    notable.map(async ([name, [old, latest]]) => {
      const notes = await readPackageNotes(
        {
          name,
          old,
          new: latest,
          changelog: null,
          homepage: null,
          repository: null,
          revisions: [null, null],
        },
        DEPENDENCY_BUDGET,
      );
      return notes && { dependency: name, old, new: latest, ...notes };
    }),
  );
  return described.filter((update) => update !== undefined);
}

function majorUpdates(updates: Map<string, [string, string]>): string[] {
  return [...updates]
    .filter(([, [old, latest]]) => old.split(".")[0] !== latest.split(".")[0])
    .map(([name, [old, latest]]) => `${name} ${old} → ${latest}`);
}

async function readNixpkgs(
  forge: Forge,
  revisions: [string, string],
  systems: System[],
  budget: Budget,
  terms: RegExp | undefined,
): Promise<InputNotes> {
  const isUnused = unusedModuleCheck(systems);
  const used = new Set(systems.flatMap(({ moduleFiles }) => moduleFiles));
  const updates = singleUpdates(systems);
  const [notes, modules] = await Promise.all([
    readNixpkgsNotes(forge, ...revisions),
    readModuleChanges(forge, ...revisions, used).catch(() => []),
  ]);
  return {
    releaseNotes: fitBlocks(
      notes.filter((note) => !isUnused(note)),
      budget.notes,
      terms,
    ),
    diff: fitPatches(modules, budget.patches, used),
    majorUpdates: majorUpdates(updates),
  };
}

async function readRepository(
  forge: Forge,
  revisions: [string, string],
  systems: System[],
  budget: Budget,
  terms: RegExp | undefined,
): Promise<InputNotes> {
  const [changes, releases, tags] = await Promise.all([
    forge.compare(...revisions),
    forge.releases().catch(() => []),
    forge.tags().catch(() => []),
  ]);
  const included = new Set(changes.commits.map(({ id }) => id));
  const newTags = new Set(
    tags.filter(({ commit }) => included.has(commit)).map(({ name }) => name),
  );
  const notes = [
    ...releases
      .filter(({ tag }) => newTags.has(tag))
      .map(({ tag, notes }) => `# ${tag}\n\n${notes}`),
    notesInPatches(changes.files),
  ].join("\n\n");

  const isUnused = unusedModuleCheck(systems);
  const used = new Set(systems.flatMap(({ moduleFiles }) => moduleFiles));
  return {
    releaseNotes: fitBlocks(
      splitBlocks(clean(notes)).filter((note) => !isUnused(note)),
      budget.notes,
      terms,
    ),
    commits: fitCommits(changes.commits, budget.commits, terms),
    diff: fitPatches(changes.files, budget.patches, used),
  };
}

export function isNixpkgs(update: InputUpdate): boolean {
  return update.repository?.toLowerCase() === NIXPKGS.toLowerCase();
}

/** Returns nothing when there is nothing to read about the update. */
export async function readInputNotes(
  update: InputUpdate,
  systems: System[],
  budget: Budget,
  terms?: RegExp,
): Promise<InputNotes | undefined> {
  const forge = openForge(update.repository);
  if (!forge || !update.old || !update.new) {
    return undefined;
  }

  const read = isNixpkgs(update) ? readNixpkgs : readRepository;
  const notes = await read(
    forge,
    [update.old, update.new],
    systems,
    budget,
    terms,
  ).catch(() => ({}));
  const found = Object.entries(notes).filter(([, value]) => value.length > 0);
  return found.length > 0 ? Object.fromEntries(found) : undefined;
}
