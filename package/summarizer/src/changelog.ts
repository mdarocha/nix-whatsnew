import { readUrl } from "@oh-my-pi/pi-coding-agent/web/read";

const FETCH_TIMEOUT_MS = 30_000;
export const MAX_EXCERPT_LENGTH = 12_000;

const LINK_TARGET = /\]\([^()\s]*\)/g;

export interface Update {
  name: string;
  old: string;
  new: string;
  changelog: string;
}

function findVersion(
  page: string,
  version: string,
  start = 0,
): { start: number; end: number } | undefined {
  const number = `(?<![\\w.])v?${RegExp.escape(version)}(?![\\w.])`;
  // Real headings first: GitHub's release lists open with links that look like plain ones.
  for (const pattern of [`^#+ .*?${number}`, `^[^\\w\\n]*${number}`]) {
    const expression = new RegExp(pattern, "gm");
    expression.lastIndex = start;
    const match = expression.exec(page);
    if (match) {
      return { start: match.index, end: expression.lastIndex };
    }
  }
  return undefined;
}

/** Cuts the page down to the part between the two versions, when it names them. */
export function changelogExcerpt(
  page: string,
  oldVersion: string,
  newVersion: string,
): string {
  const newest = findVersion(page, newVersion);
  if (!newest) {
    return page.slice(0, MAX_EXCERPT_LENGTH);
  }

  const end = findVersion(page, oldVersion, newest.end)?.start;
  return page.slice(newest.start, end).slice(0, MAX_EXCERPT_LENGTH);
}

/** Reads the part of the changelog about an update. Empty when the page can't be read. */
export async function readChangelog(update: Update): Promise<string> {
  try {
    const { content = "" } = await readUrl(update.changelog, {
      browser: false,
      timeoutMs: FETCH_TIMEOUT_MS,
    });
    return changelogExcerpt(
      content.replaceAll(LINK_TARGET, "]"),
      update.old,
      update.new,
    );
  } catch {
    return "";
  }
}
