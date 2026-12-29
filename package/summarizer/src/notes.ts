/** Cuts release notes, commits and diffs down to what is worth the model's attention. */
import type { Commit, FileChange } from "./forge.ts";

const SECURITY =
  /\b(?:CVEs?\b|GHSA-|RCE\b|remote code|security|vulnerab|exploit|privilege|bypass|overflow|out[- ]of[- ]bounds|use[- ]after[- ]free|denial[- ]of[- ]service)/i;
const BREAKING =
  /\b(?:breaking|incompatib|removed\b|dropp?(?:ed|s)?\b.*\bsupport|deprecat|migrat|no longer|now requires?|must\b|by default|default(?:s|ed)? (?:to|value|changed)|regress|corrupt|data loss)/i;
const BREAKING_HEADING =
  /breaking|security|incompatib|deprecat|removed|removal|migrat|upgrad/i;
const FAILURE = /\b(?:crash|hang|freez|deadlock|leak|fail)/i;
/** Entries about building, testing or documenting a project. */
const INTERNAL =
  /^\s*(?:[-*•+o]\s+)?(?:\*\*)?(?:build|ci|cmake|configure|autotools|meson|msvc|tests?(?:\/\w+|\d+)?|docs?|man(?: page)?|examples?|tidy-up|typos?|refactor)\b[^\s]*(?:\*\*)?:/i;

const HEADING = /^(?:#{1,6} .+|\*\* .+|\S.*\n(?:={3,}|-{3,}))$/;
const ITEM = /^(?: {0,2})(?:[-*•+o]|\d+[.)])\s/;

/** Entries and sections about other platforms than this one. */
const OTHER_PLATFORM = new RegExp(
  `^\\W*(?:\\w+ )?(?:android|containers?|docker|freebsd|helm|ios|kubernetes|netbsd|openbsd|synology|tvos|windows|${process.platform === "darwin" ? "linux" : "macos|os x"})\\b`,
  "i",
);

const HTML_COMMENT = /<!--.*?-->/gs;
const IMAGE = /!\[[^\]]*\]\([^)]*\)|<img[^>]*>/g;
const LINK = /\[([^\]]*)\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*\)/g;
/** How the manuals of nixpkgs and Home Manager refer to an option, whose name replaces the empty text. */
const OPTION_LINK = /\[\]\(#opt-([^)\s]+)\)/g;
const ROLE = /\{(?:option|command|file|var|env|manpage)\}(?=`)/g;
const TAG =
  /<\/?(?:a|b|br|code|details|div|em|h\d|hr|i|kbd|li|ol|p|picture|source|span|strong|sub|summary|table|tbody|td|th|thead|tr|ul)(?:\s[^>]*)?\/?>/gi;
const ADDRESS = /<?https?:\/\/[^\s)>\]]+>?/g;
const CREDIT =
  /\s*(?:\bby @[\w-]+(?:\[bot\])?(?:,? @[\w-]+)*(?: in(?= |$|\n))?|\(?(?:[0-9a-f]{7,40}(?:, )?)+\)|\(@[\w-]+(?:, @[\w-]+)*\))/g;
/** Sections and lines of releases about anything but the changes. */
const UNRELATED =
  /^(?:#{1,6} |\*\*)?(?:new contributors|contributors|full changelog|checksums?|sha-?256|verif(?:y|ication)|assets|downloads?|install(?:ation|ing)?\b|docker images?|thanks|acknowledge?ments|sponsors)/i;
const CHECKSUM = /\b[0-9a-f]{40,}\b/;
const TRAILER =
  /^(?:signed-off-by|co-authored-by|reviewed-by|tested-by|acked-by|cc|link|change-id|cherry-pick(?:ed)?|part-of|fixes|closes|refs?|updates|\(cherry picked from.*):?\s/i;

const ROUTINE_COMMIT =
  /^(?:merge\b|bump\b|maintainers\b|(?:chore|ci|test|tests|docs?|style|build)(?:\([^)]*\))?!?:|\[?(?:ci|tests?|docs?)\]?:|update (?:flake|lock|dependenc|translation|changelog|readme)|flake\.lock|release\b|v?\d+(?:\.\d+)+$)/i;
const ROUTINE_FILE =
  /(?:^|\/)(?:hashes|sources?|versions?)\.json$|(?:^|\/)(?:\.github|\.gitlab|\.forgejo|ci|tests?|testing|__tests__|spec|docs?|man|examples?|vendor|maintainers|node_modules|po|locales?|translations?|fixtures|snapshots)\/|(?:\.lock|lock\.(?:json|yaml)|-lock\.json|go\.sum|\.(?:md|po|pot|svg|snap|min\.js|map|rst|adoc|txt|test\.\w+|gitlab-ci\.yml)|_test\.\w+)$/i;
const MAX_COMMIT_LENGTH = 400;
const NOTES_FILE =
  /(?:^|\/)(?:news|changes|changelog(?=\.)|history|release[-_]?notes?)(?:\.(?:md|txt|rst|adoc))?$|(?:^|\/)(?:release[-_]?notes|changelogs?|news)\/.+\.(?:md|txt|rst|adoc|nix)$/i;

/** Removes links, credits and checksums, which cost tokens and say nothing about the changes. */
export function clean(text: string): string {
  const lines = text
    .replaceAll("\r", "")
    .replace(HTML_COMMENT, "")
    .replace(IMAGE, "")
    .replace(OPTION_LINK, "`$1`")
    .replace(ROLE, "")
    .replace(LINK, "$1")
    .replace(TAG, "")
    .replace(ADDRESS, "")
    .replace(CREDIT, "")
    .split("\n");

  const kept: string[] = [];
  let unrelated = false;
  for (const line of lines) {
    if (/^#{1,6} /.test(line)) {
      unrelated = UNRELATED.test(line);
    }
    const isEmptyItem = /^[\s*•-]+$/.test(line) && !/^-{3,}$/.test(line);
    if (
      !unrelated &&
      !isEmptyItem &&
      !UNRELATED.test(line) &&
      !CHECKSUM.test(line)
    ) {
      kept.push(line.trimEnd());
    }
  }
  return kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Whether any of the notes are about a security fix. */
export function mentionsSecurity(notes: object): boolean {
  return SECURITY.test(JSON.stringify(notes));
}

/** Splits a text into headings, list items and paragraphs. */
export function splitBlocks(text: string): string[] {
  const blocks: string[] = [];
  let paragraph = true;
  for (const line of text.split("\n")) {
    const underline = /^(?:={3,}|-{3,})$/.test(line) && !paragraph;
    const continues =
      underline ||
      (!paragraph && !ITEM.test(line) && !/^(?:#{1,6}|\*\*) /.test(line)) ||
      // An item can have several paragraphs.
      (paragraph && /^\s{2,}\S/.test(line) && !ITEM.test(line));
    if (line === "") {
      paragraph = true;
      continue;
    }

    if (continues && blocks.length > 0 && !HEADING.test(blocks.at(-1)!)) {
      blocks.push(`${blocks.pop()}\n${line}`);
    } else {
      blocks.push(line);
    }
    paragraph = false;
  }
  return blocks;
}

function importance(block: string, terms: RegExp | undefined): number {
  return (
    (SECURITY.test(block) ? 4 : 0) +
    (terms?.test(block) ? 4 : 0) +
    (BREAKING.test(block) ? 3 : 0) +
    (FAILURE.test(block) ? 1 : 0) -
    (INTERNAL.test(block) || OTHER_PLATFORM.test(block) ? 6 : 0)
  );
}

/**
 * Keeps the most important blocks that fit, in their order and with their headings. `terms` matches the names of
 * what a system uses.
 */
export function fitBlocks(
  blocks: string[],
  maxLength: number,
  terms?: RegExp,
): string {
  const headings = new Map<number, number>();
  let heading: number | undefined;
  const items = blocks.flatMap((block, index) => {
    if (HEADING.test(block)) {
      heading = index;
      return [];
    }
    if (heading !== undefined) {
      headings.set(index, heading);
    }
    const title = heading === undefined ? "" : blocks[heading]!;
    return [
      {
        index,
        block,
        rank:
          importance(block, terms) +
          (BREAKING_HEADING.test(title) ? 4 : 0) -
          (OTHER_PLATFORM.test(title) ? 8 : 0),
      },
    ];
  });

  const chosen = new Set<number>();
  let length = 0;
  let omitted = 0;
  for (const { index, block } of items.toSorted((a, b) => b.rank - a.rank)) {
    const title = headings.get(index);
    const added =
      block.length +
      (title === undefined || chosen.has(title) ? 0 : blocks[title]!.length);
    if (length + added > maxLength) {
      omitted++;
      continue;
    }
    length += added;
    chosen.add(index);
    if (title !== undefined) {
      chosen.add(title);
    }
  }

  const kept = blocks.filter((_, index) => chosen.has(index));
  if (omitted > 0) {
    kept.push(`[${omitted} less important entries left out]`);
  }
  return kept.join("\n");
}

export function fitNotes(
  text: string,
  maxLength: number,
  terms?: RegExp,
): string {
  return fitBlocks(splitBlocks(clean(text)), maxLength, terms);
}

/**
 * Returns what a new version of a file with release notes added, with the headings. An entry that was only edited
 * is marked, because the change it describes can be older.
 */
export function addedNotes(oldText: string, newText: string): string[] {
  const known = new Set(splitBlocks(oldText));
  const knownLines = new Set(oldText.split("\n").map((line) => line.trim()));
  const added: string[] = [];
  let heading: string | undefined;
  for (const block of splitBlocks(newText)) {
    if (HEADING.test(block)) {
      heading = block;
      continue;
    }
    if (known.has(block)) {
      continue;
    }

    if (heading !== undefined) {
      added.push(heading);
      heading = undefined;
    }
    const edited = block
      .split("\n")
      .some((line) => line.length > 20 && knownLines.has(line.trim()));
    added.push(edited ? `[edited] ${block}` : block);
  }
  return added;
}

/** Turns an entry of Home Manager's news into one list item that says when it applies. */
function readNewsEntry(source: string): string {
  const message = /message = ''\n(.*?)\n?\s*'';/s.exec(source)?.[1] ?? "";
  if (/^\s*a new (?:module|service) is available/i.test(message)) {
    return "";
  }
  const condition = /condition =\s+(.*?);/s.exec(source)?.[1] ?? "true";
  const applies = condition === "true" ? "" : `(if ${condition}) `;
  return `- ${applies}${message}`.replaceAll(/\s+/g, " ").trim();
}

/** Returns what a change adds to the files with release notes. */
export function notesInPatches(files: FileChange[]): string {
  return files
    .filter(({ path }) => NOTES_FILE.test(path))
    .map(({ path, patch }) => {
      const added = patch
        .split("\n")
        .filter((line) => line.startsWith("+"))
        .map((line) => line.slice(1))
        .join("\n");
      return path.endsWith(".nix") ? readNewsEntry(added) : added;
    })
    .join("\n\n");
}

/** Leaves out merges, updates of dependencies and trailers. */
export function fitCommits(
  commits: Commit[],
  maxLength: number,
  terms?: RegExp,
): string {
  const messages = commits
    .map(({ message }) => message.replaceAll("\r", ""))
    .filter((message) => !ROUTINE_COMMIT.test(message))
    .map((message) => {
      const [title = "", ...body] = message.split("\n");
      const details = clean(
        body.filter((line) => !TRAILER.test(line.trim())).join("\n"),
      );
      const isWorthIt = SECURITY.test(details) || BREAKING.test(details);
      return `- ${title}${isWorthIt ? `\n  ${details.slice(0, MAX_COMMIT_LENGTH).replaceAll("\n", "\n  ")}` : ""}`;
    });
  return fitBlocks([...new Set(messages)], maxLength, terms);
}

/** Keeps the smaller patches, so that more files fit. Those of `used` files come first. */
export function fitPatches(
  files: FileChange[],
  maxLength: number,
  used: ReadonlySet<string> = new Set(),
): string {
  const candidates = files
    .filter(
      ({ path, patch }) =>
        patch && (used.has(path) || !ROUTINE_FILE.test(path)),
    )
    .toSorted(
      (a, b) =>
        Number(used.has(b.path)) - Number(used.has(a.path)) ||
        a.patch.length - b.patch.length,
    );

  const kept: string[] = [];
  let length = 0;
  for (const { path, patch } of candidates) {
    if (length + patch.length <= maxLength) {
      length += patch.length;
      kept.push(`--- ${path}\n${patch.trim()}`);
    }
  }
  const omitted = files.length - kept.length;
  if (kept.length > 0 && omitted > 0) {
    kept.push(`[changes to ${omitted} other files left out]`);
  }
  return kept.join("\n");
}

/** Compares two texts line by line, like `diff --unified=1`. */
export function diffText(oldText: string, newText: string): string {
  const [a, b] = [oldText.split("\n"), newText.split("\n")];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start++;
  }
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a.at(-1 - end) === b.at(-1 - end)
  ) {
    end++;
  }

  const [rows, columns] = [a.length - start - end, b.length - start - end];
  // Lengths of the longest common subsequence of the lines from each pair on.
  const common = Array.from(
    { length: rows + 1 },
    () => new Uint32Array(columns + 1),
  );
  for (let row = rows - 1; row >= 0; row--) {
    for (let column = columns - 1; column >= 0; column--) {
      common[row]![column] =
        a[start + row] === b[start + column]
          ? common[row + 1]![column + 1]! + 1
          : Math.max(common[row + 1]![column]!, common[row]![column + 1]!);
    }
  }

  const lines: string[] = [];
  let [row, column] = [0, 0];
  let isNewHunk = true;
  while (row < rows || column < columns) {
    const [before, after] = [a[start + row], b[start + column]];
    if (row < rows && column < columns && before === after) {
      row++;
      column++;
      isNewHunk = true;
      continue;
    }

    if (isNewHunk) {
      lines.push("@@", ` ${a[start + row - 1] ?? ""}`);
      isNewHunk = false;
    }
    if (
      column >= columns ||
      (row < rows && common[row + 1]![column]! >= common[row]![column + 1]!)
    ) {
      lines.push(`-${before}`);
      row++;
    } else {
      lines.push(`+${after}`);
      column++;
    }
  }
  return lines.join("\n");
}
