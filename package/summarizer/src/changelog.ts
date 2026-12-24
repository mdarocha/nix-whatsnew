import { readUrl } from "@oh-my-pi/pi-coding-agent/web/read";

const FETCH_TIMEOUT_MS = 30_000;
export const MAX_EXCERPT_LENGTH = 100_000;

const LINK_TARGET = /\]\([^()\s]*\)/g;
const RELEASE_PAGE = /^(.+\/releases)\/tag\/|^(.+\/-\/releases)\//;

export interface Update {
  name: string;
  old: string;
  new: string;
  changelog: string;
}

/** A line that could be the title of a version's section. */
interface Title {
  start: number;
  /** Equal for the titles of one list of versions. */
  style: string;
}

function titleStyle(textBefore: string): string {
  return textBefore.toLowerCase().replaceAll(/\d+/g, "0");
}

function findTitles(page: string, version: string): Title[] {
  const parts = version.split(/[._-]/).map((part) => RegExp.escape(part));
  // 2.52.0 is often called 2.52.
  const optional = parts.length > 2 && parts.at(-1) === RegExp.escape("0");
  const number =
    parts.slice(0, optional ? -1 : undefined).join("[._-]") +
    (optional ? "(?:[._-]0)?" : "");
  const line = new RegExp(
    `^(.*?)(?<!\\d[._-]?)${number}(?![._-]?\\d)(.*)`,
    "gm",
  );

  return [...page.matchAll(line)]
    .filter(
      // A wrapped sentence can start with a version too.
      ([, before = "", after = ""]) =>
        before.startsWith("#") || !/^[,.]? [a-z]/.test(after),
    )
    .map(({ index, 1: before = "" }) => ({
      start: index,
      style: titleStyle(before),
    }));
}

/** Whether there is more than a list of versions, such as a table of contents. */
function hasNotes(section: string): boolean {
  return section
    .split("\n")
    .some((line) => /\w/.test(line) && !/\d[._-]\d/.test(line));
}

function sectionEnd(page: string, title: Title): number {
  const nextLine = page.indexOf("\n", title.start) + 1;
  if (nextLine === 0) {
    return page.length;
  }

  for (const { 0: line, index } of page.slice(nextLine).matchAll(/^.+$/gm)) {
    const [, before] = /^(.*?)\d+[._-]\d/.exec(line) ?? [];
    if (before !== undefined && titleStyle(before) === title.style) {
      return nextLine + index;
    }
  }
  return page.length;
}

/** The longest part between titles of the two versions, when the page has them in the same style. */
function findSection(
  page: string,
  oldVersion: string,
  newVersion: string,
): string | undefined {
  const olds = findTitles(page, oldVersion);
  const news = findTitles(page, newVersion);

  const newestFirst = news.map((title) => {
    const end = olds.find(
      ({ start, style }) => start > title.start && style === title.style,
    );
    return end ? page.slice(title.start, end.start) : "";
  });
  const oldestFirst = news.map((title) => {
    const start = olds.findLast(
      ({ start, style }) => start < title.start && style === title.style,
    );
    return start ? page.slice(start.start, sectionEnd(page, title)) : "";
  });

  for (const sections of [newestFirst, oldestFirst]) {
    const [longest] = sections
      .filter(hasNotes)
      .sort((a, b) => b.length - a.length);
    if (longest) {
      return longest;
    }
  }
  return undefined;
}

/**
 * Cuts the page down to the part between the two versions. When it isn't clear where that is, keeps the
 * whole page, or as much as fits from the new version on.
 */
export function changelogExcerpt(
  page: string,
  oldVersion: string,
  newVersion: string,
): string {
  const section = findSection(page, oldVersion, newVersion) ?? page;
  if (section.length <= MAX_EXCERPT_LENGTH) {
    return section;
  }

  const titles = findTitles(section, newVersion);
  const { start } = titles.find(({ style }) => style.startsWith("#")) ??
    titles[0] ?? { start: 0 };
  return section.slice(start, start + MAX_EXCERPT_LENGTH);
}

async function readPage(url: string): Promise<string> {
  try {
    const { content = "" } = await readUrl(url, {
      browser: false,
      timeoutMs: FETCH_TIMEOUT_MS,
    });
    return content.replaceAll(LINK_TARGET, "]");
  } catch {
    return "";
  }
}

/** Reads the part of the changelog about an update. Empty when the page can't be read. */
export async function readChangelog(update: Update): Promise<string> {
  const [, tagged, plain] = RELEASE_PAGE.exec(update.changelog) ?? [];
  const list = tagged ?? plain;
  const [page, releases] = await Promise.all([
    readPage(update.changelog),
    // The page of a release says nothing about the ones that the update skipped.
    list ? readPage(list) : "",
  ]);

  const excerpt = changelogExcerpt(page, update.old, update.new);
  if (findTitles(releases, update.new).length === 0) {
    return excerpt;
  }
  return `${excerpt}\n${changelogExcerpt(releases, update.old, update.new)}`.slice(
    0,
    MAX_EXCERPT_LENGTH,
  );
}
