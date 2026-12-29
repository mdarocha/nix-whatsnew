/** Collects what is known about the update of a package: release notes first, then the changes to its source. */
import { findSection, fromVersion } from "./changelog.ts";
import {
  addressRevision,
  type Forge,
  openForge,
  parseFileAddress,
} from "./forge.ts";
import { fetchText, readPage } from "./http.ts";
import {
  isKernelTitleRelevant,
  knownPage,
  knownRepository,
  readGnuNotes,
  readDebianNotes,
  readFixedVulnerabilities,
  readKernelSeries,
  readKernelTitles,
} from "./known.ts";
import {
  addedNotes,
  fitBlocks,
  fitCommits,
  fitNotes,
  fitPatches,
  notesInPatches,
} from "./notes.ts";
import { compareVersions, findTag, tagsBetween } from "./versions.ts";

const KERNEL_HOMEPAGE = "https://www.kernel.org/";

/** In characters. A token has about four. */
export interface Budget {
  notes: number;
  commits: number;
  patches: number;
}

// Shorter notes only name the version or link to a list of commits.
const MIN_NOTES_LENGTH = 200;
const FILE_LINK = /https:\/\/[^\s)>\]]+\.(?:md|txt|rst)/;

/** What the systems use, to prefer notes about it. */
export interface Focus {
  terms?: RegExp;
  drivers?: string[];
}

export interface PackageUpdate {
  name: string;
  old: string;
  new: string;
  changelog: string | null;
  homepage: string | null;
  repository: string | null;
  /** The old and new revision of the source, when the package names them. */
  revisions: [string | null, string | null];
}

export interface PackageNotes {
  releaseNotes?: string;
  commits?: string;
  diff?: string;
  /** A page that may be about other versions too. */
  page?: string;
  fixedVulnerabilities?: string[];
}

/** Returns the notes of the releases that an update goes through, under their tags. */
async function readReleases(
  forge: Forge,
  update: PackageUpdate,
): Promise<string> {
  const releases = await forge.releases().catch(() => []);
  const notes = new Map(releases.map(({ tag, notes }) => [tag, notes]));
  const parts = await Promise.all(
    tagsBetween([...notes.keys()], update.old, update.new).map(async (tag) => {
      const text = notes.get(tag)!;
      const linked = FILE_LINK.exec(text)?.[0];
      const file =
        text.length < MIN_NOTES_LENGTH && linked?.startsWith(`${forge.url}/`)
          ? parseFileAddress(linked)
          : undefined;
      const content = file
        ? await forge.readFile(file.revision, file.path)
        : text;
      return content && `# ${tag}\n\n${content}`;
    }),
  );
  return parts.filter(Boolean).join("\n\n");
}

/** Returns the revisions of an update in its repository, from the package itself or from the tags. */
async function findRevisions(
  forge: Forge,
  update: PackageUpdate,
): Promise<[string, string] | undefined> {
  const [oldRevision, newRevision] = update.revisions;
  if (oldRevision && newRevision) {
    return [oldRevision, newRevision];
  }

  const named = addressRevision(update.changelog ?? "");
  if (named?.includes(update.new)) {
    return [named.replace(update.new, update.old), named];
  }

  const tags = (await forge.tags().catch(() => [])).map(({ name }) => name);
  const [oldTag, newTag] = [update.old, update.new].map((version) =>
    findTag(tags, version),
  );
  return oldTag && newTag ? [oldTag, newTag] : undefined;
}

/** Reads the changelog in the repository, as it is on the forge. */
async function readChangelogFile(
  forge: Forge,
  update: PackageUpdate,
): Promise<string> {
  const file = parseFileAddress(update.changelog ?? "");
  if (!file) {
    return "";
  }

  const page = await forge.readFile(file.revision, file.path);
  const section = findSection(page, update.old, update.new);
  if (section !== undefined || !page) {
    return section ?? "";
  }
  const revisions = await findRevisions(forge, update);
  const before = revisions && (await forge.readFile(revisions[0], file.path));
  return before ? addedNotes(before, page).join("\n\n") : page;
}

async function readChanges(
  forge: Forge,
  update: PackageUpdate,
  budget: Budget,
  terms: RegExp | undefined,
): Promise<PackageNotes> {
  const revisions = await findRevisions(forge, update);
  const changes =
    revisions && (await forge.compare(...revisions).catch(() => undefined));
  if (!changes) {
    return {};
  }

  const releaseNotes = fitNotes(
    notesInPatches(changes.files),
    budget.notes,
    terms,
  );
  if (releaseNotes.length >= MIN_NOTES_LENGTH) {
    return { releaseNotes };
  }
  return {
    commits: fitCommits(changes.commits, budget.commits, terms),
    diff: fitPatches(changes.files, budget.patches),
  };
}

async function readKernelNotes(
  update: PackageUpdate,
  budget: Budget,
  { terms, drivers = [] }: Focus,
): Promise<PackageNotes> {
  const titles = await readKernelTitles(update.old, update.new);
  if (titles.length > 0) {
    const items = titles
      .filter((title) => isKernelTitleRelevant(title, drivers))
      .map((title) => `- ${title}`);
    return { commits: fitBlocks(items, budget.commits) };
  }
  const series = await readKernelSeries(update.new);
  return { releaseNotes: fitNotes(series, budget.notes, terms) };
}

/** Reads the release notes that aren't on a forge, or that a forge doesn't give. */
async function readWebsite(
  update: PackageUpdate,
): Promise<{ notes?: string; page?: string }> {
  const { name, old, new: latest, changelog, homepage } = update;
  const gnuNotes = await readGnuNotes(homepage, latest);
  if (gnuNotes) {
    return { notes: findSection(gnuNotes, old, latest) };
  }

  const address = knownPage(name) ?? changelog;
  if (!address) {
    return {};
  }

  const page = (await fetchText(address)) || (await readPage(address));
  const isAboutUpdate = address.includes(latest);
  const notes =
    findSection(page, old, latest) ?? (isAboutUpdate ? page : undefined);
  return { notes, page: fromVersion(page, latest) };
}

async function readDebian(update: PackageUpdate): Promise<string> {
  const page = await readDebianNotes(update.name, update.new);
  // Nothing tells which version other parts are about.
  return findSection(page, update.old, update.new) ?? "";
}

async function readNotes(
  update: PackageUpdate,
  budget: Budget,
  focus: Focus,
): Promise<PackageNotes> {
  if (update.homepage === KERNEL_HOMEPAGE) {
    return readKernelNotes(update, budget, focus);
  }

  const { terms } = focus;
  const fit = (text: string) => fitNotes(text, budget.notes, terms);
  const changelogForge = openForge(update.changelog);
  const forge =
    changelogForge ??
    knownRepository(update.name) ??
    openForge(update.repository) ??
    openForge(update.homepage);

  let releaseNotes = "";
  if (forge) {
    releaseNotes = fit(
      (await readChangelogFile(forge, update)) ||
        (await readReleases(forge, update)),
    );
  }
  if (releaseNotes.length >= MIN_NOTES_LENGTH) {
    return { releaseNotes };
  }

  // The address of a forge leads to a web page with the same text that the forge just didn't give.
  const website = changelogForge ? {} : await readWebsite(update);
  const websiteNotes = fit(website.notes ?? "");
  if (websiteNotes) {
    return { releaseNotes: websiteNotes };
  }

  const changes = forge ? await readChanges(forge, update, budget, terms) : {};
  if (releaseNotes || Object.values(changes).some(Boolean)) {
    return { releaseNotes, ...changes };
  }

  const debianNotes = fit(await readDebian(update));
  if (debianNotes) {
    return { releaseNotes: debianNotes };
  }
  const page = website.page ?? (await readWebsite(update)).page;
  return page ? { page: fit(page) } : {};
}

/** Returns nothing when there is nothing to read about the update. */
export async function readPackageNotes(
  update: PackageUpdate,
  budget: Budget,
  focus: Focus = {},
): Promise<PackageNotes | undefined> {
  const isDowngrade = (compareVersions(update.old, update.new) ?? -1) >= 0;
  if (isDowngrade && !update.revisions.every(Boolean)) {
    return undefined;
  }

  const [notes, fixedVulnerabilities] = await Promise.all([
    readNotes(update, budget, focus),
    readFixedVulnerabilities(update.name, update.old, update.new),
  ]);
  const found = Object.entries({
    ...notes,
    ...(fixedVulnerabilities.length > 0 && { fixedVulnerabilities }),
  }).filter(([, value]) => value.length > 0);
  return found.length > 0 ? Object.fromEntries(found) : undefined;
}
