/** A version such as `v3.5.10` or `curl-8_24_0`, split into its prefix and numbers. */
interface Version {
  prefix: string;
  numbers: number[];
}

const PRERELEASE = /\d[._-]?(?:a|alpha|b|beta|dev|pre|preview|rc)[._-]?$/i;

/** Undefined for anything that isn't a final release, such as `2.0-rc1`. */
export function parseVersion(text: string): Version | undefined {
  const [, prefix, digits] =
    /^(.*?)(\d+(?:[._-]\d+)*)(?:\+.*)?$/.exec(
      text.replace(/^refs\/tags\//, ""),
    ) ?? [];
  return digits === undefined || PRERELEASE.test(prefix!)
    ? undefined
    : { prefix: prefix!, numbers: digits.split(/[._-]/).map(Number) };
}

function compareNumbers(a: number[], b: number[]): number {
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
}

/** Negative when `a` is older than `b`. Undefined when they can't be compared. */
export function compareVersions(a: string, b: string): number | undefined {
  const [left, right] = [parseVersion(a), parseVersion(b)];
  return left && right && compareNumbers(left.numbers, right.numbers);
}

/** Whether a version is after the old one, up to the new one. */
export function isBetween(
  version: string,
  oldVersion: string,
  newVersion: string,
): boolean {
  const [afterOld, afterNew] = [oldVersion, newVersion].map((other) =>
    compareVersions(version, other),
  );
  return (
    afterOld !== undefined &&
    afterNew !== undefined &&
    afterOld > 0 &&
    afterNew <= 0
  );
}

export function findTag(tags: string[], version: string): string | undefined {
  return tags.find((tag) => compareVersions(tag, version) === 0);
}

/** The tags after the old version up to the new one, newest first. Repositories can also have tags of other things. */
export function tagsBetween(
  tags: string[],
  oldVersion: string,
  newVersion: string,
): string[] {
  const known = findTag(tags, newVersion) ?? findTag(tags, oldVersion);
  if (known === undefined) {
    return [];
  }

  const { prefix } = parseVersion(known)!;
  return tags
    .filter(
      (tag) =>
        parseVersion(tag)?.prefix === prefix &&
        isBetween(tag, oldVersion, newVersion),
    )
    .sort((a, b) => compareVersions(b, a)!);
}
