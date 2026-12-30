/** Finds the part of a page with release notes that is about an update. */
import { isBetween } from "./versions.ts";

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
export function findSection(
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

/** Returns the notes above the old version, for a page that leaves out the newest releases. */
export function notesSince(
  page: string,
  oldVersion: string,
  newVersion: string,
): string | undefined {
  for (const { start: end, style } of findTitles(page, oldVersion)) {
    const newer = page.slice(0, end);
    const title = [...newer.matchAll(/^(.*?)(\d+(?:[._-]\d+)*)/gm)].find(
      ([, before = "", version = ""]) =>
        titleStyle(before) === style &&
        isBetween(version, oldVersion, newVersion),
    );
    if (title) {
      return newer.slice(title.index);
    }
  }
  return undefined;
}

/** Returns the page from the new version on, for a page whose sections can't be told apart. */
export function fromVersion(page: string, version: string): string {
  const titles = findTitles(page, version);
  const { start } = titles.find(({ style }) => style.startsWith("#")) ??
    titles[0] ?? { start: 0 };
  return page.slice(start);
}
