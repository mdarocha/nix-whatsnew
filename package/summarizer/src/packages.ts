/** Collects what is known about the update of a package: release notes first, then the changes to its source. */
import { findSection, fromVersion, notesSince } from "./changelog.ts";
import {
  addressRevision,
  type Forge,
  openForge,
  parseFileAddress,
} from "./forge.ts";
import { fetchText, readPage } from "./http.ts";
import {
  describeVulnerabilities,
  knownFile,
  knownPage,
  knownRepository,
  readGnuNotes,
  readDebianNotes,
  readFixedVulnerabilities,
  readKernelCommits,
  readKernelSeries,
} from "./known.ts";
import {
  addedNotes,
  clean,
  describeCommits,
  describePatches,
  notesInPatches,
  splitBlocks,
} from "./notes.ts";
import { compareVersions, findTag, tagsBetween } from "./versions.ts";

const KERNEL_HOMEPAGE = "https://www.kernel.org/";

// Shorter notes only name the version or link to a list of commits.
const MIN_NOTES_LENGTH = 200;
const FILE_LINK = /https:\/\/[^\s)>\]]+\.(?:md|txt|rst)/;
const VULNERABILITY = /\bCVE-\d{4}-\d{4,}\b/g;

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

/** Everything there is to read about an update, as lists of entries. */
export interface Notes {
  releaseNotes?: string[];
  commits?: string[];
  /** One entry for each file. */
  diff?: string[];
  /** A page that may be about other versions too. */
  page?: string[];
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
): Promise<Notes> {
  const revisions = await findRevisions(forge, update);
  const changes =
    revisions && (await forge.compare(...revisions).catch(() => undefined));
  if (!changes) {
    return {};
  }

  const releaseNotes = clean(notesInPatches(changes.files));
  if (releaseNotes.length >= MIN_NOTES_LENGTH) {
    return { releaseNotes: splitBlocks(releaseNotes) };
  }
  return {
    commits: describeCommits(changes.commits),
    diff: describePatches(changes.files),
  };
}

async function readKernelNotes(update: PackageUpdate): Promise<Notes> {
  const commits = await readKernelCommits(update.old, update.new);
  return commits.length > 0
    ? { commits: describeCommits(commits) }
    : { releaseNotes: splitBlocks(clean(await readKernelSeries(update.new))) };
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
    findSection(page, old, latest) ??
    notesSince(page, old, latest) ??
    (isAboutUpdate ? page : undefined);
  return { notes, page: fromVersion(page, latest) };
}

async function readDebian(update: PackageUpdate): Promise<string> {
  const page = await readDebianNotes(update.name, update.new);
  // Nothing tells which version other parts are about.
  return findSection(page, update.old, update.new) ?? "";
}

async function readNotes(update: PackageUpdate): Promise<Notes> {
  if (update.homepage === KERNEL_HOMEPAGE) {
    return readKernelNotes(update);
  }

  const changelogForge = openForge(update.changelog);
  const forge =
    changelogForge ??
    knownRepository(update.name) ??
    openForge(update.repository) ??
    openForge(update.homepage);

  const releaseNotes = clean(
    forge
      ? (await readChangelogFile(forge, update)) ||
          (await readReleases(forge, update))
      : "",
  );
  if (releaseNotes.length >= MIN_NOTES_LENGTH) {
    return { releaseNotes: splitBlocks(releaseNotes) };
  }

  // The address of a forge leads to a web page with the same text that the forge just didn't give.
  const website = changelogForge ? {} : await readWebsite(update);
  const websiteNotes = clean(website.notes ?? "");
  if (websiteNotes) {
    return { releaseNotes: splitBlocks(websiteNotes) };
  }

  const changes = forge ? await readChanges(forge, update) : {};
  if (releaseNotes || Object.values(changes).some(({ length }) => length > 0)) {
    return { releaseNotes: splitBlocks(releaseNotes), ...changes };
  }

  const debianNotes = clean(await readDebian(update));
  if (debianNotes) {
    return { releaseNotes: splitBlocks(debianNotes) };
  }
  const page = website.page ?? (await readWebsite(update)).page;
  return page ? { page: splitBlocks(clean(page)) } : {};
}

/** Returns nothing when there is nothing to read about the update. */
export async function readPackageNotes(
  update: PackageUpdate,
): Promise<Notes | undefined> {
  const isDowngrade = (compareVersions(update.old, update.new) ?? -1) >= 0;
  if (isDowngrade && !update.revisions.every(Boolean)) {
    return undefined;
  }

  const changelog = knownFile(update.name, update.new) ?? update.changelog;
  const [notes, listed] = await Promise.all([
    readNotes({ ...update, changelog }),
    readFixedVulnerabilities(update.name, update.old, update.new),
  ]);
  const named = notes.releaseNotes?.join("\n").match(VULNERABILITY) ?? [];
  const fixedVulnerabilities = await describeVulnerabilities([
    ...new Set([...listed, ...named]),
  ]);
  const found = Object.entries({
    ...notes,
    ...(fixedVulnerabilities.length > 0 && { fixedVulnerabilities }),
  }).filter(([, value]) => value.length > 0);
  return found.length > 0 ? Object.fromEntries(found) : undefined;
}
