/** Where projects keep their release notes when neither the package nor its forge tells. */
import { type Commit, type Forge, openForge } from "./forge.ts";
import { fetchJson, fetchText, readPage, request } from "./http.ts";
import { compareVersions, isBetween, parseVersion } from "./versions.ts";

const MAX_KERNEL_RELEASES = 10;

/** Repositories of packages that name another website, or none. */
const REPOSITORIES: Record<string, string> = {
  curl: "https://github.com/curl/curl",
  expat: "https://github.com/libexpat/libexpat",
  gnutls: "https://gitlab.com/gnutls/gnutls",
  iperf: "https://github.com/esnet/iperf",
  libarchive: "https://github.com/libarchive/libarchive",
  libssh2: "https://github.com/libssh2/libssh2",
  libxml2: "https://gitlab.gnome.org/GNOME/libxml2",
  nginx: "https://github.com/nginx/nginx",
  nghttp2: "https://github.com/nghttp2/nghttp2",
  nix: "https://github.com/NixOS/nix",
  openssl: "https://github.com/openssl/openssl",
  strace: "https://github.com/strace/strace",
  sudo: "https://github.com/sudo-project/sudo",
  systemd: "https://github.com/systemd/systemd",
  tcpdump: "https://github.com/the-tcpdump-group/tcpdump",
  xz: "https://github.com/tukaani-project/xz",
  zlib: "https://github.com/madler/zlib",
  zsh: "https://github.com/zsh-users/zsh",
};

/** Libraries that much of a system depends on, so their updates matter even though nobody installs them. */
export const NOTABLE_DEPENDENCIES: ReadonlySet<string> = new Set([
  "expat",
  "gnutls",
  "libarchive",
  "libssh2",
  "libxml2",
  "nghttp2",
  "openssl",
  "sqlite",
  "xz",
  "zlib",
]);

/** Pages with the notes of every version. */
const PAGES: Record<string, string> = {
  dnsmasq: "https://thekelleys.org.uk/dnsmasq/CHANGELOG",
  nano: "https://www.nano-editor.org/dist/latest/NEWS",
  sqlite: "https://sqlite.org/changes.html",
};

/** Files with the notes, for releases that only say how to install them. */
const FILES: Record<string, (version: string) => string> = {
  "neovim-unwrapped": (version) =>
    `https://github.com/neovim/neovim/blob/v${version}/runtime/doc/news.txt`,
};

const GNU_HOMEPAGE = /^https?:\/\/(?:www\.)?gnu\.org\/software\/([\w-]+)/;
const GNU_MIRROR = "https://mirrors.kernel.org/gnu";

export function knownRepository(name: string): Forge | undefined {
  return openForge(REPOSITORIES[name] ?? null);
}

export function knownFile(name: string, version: string): string | undefined {
  return FILES[name]?.(version);
}

export function knownPage(name: string): string | undefined {
  return PAGES[name];
}

/** Reads `NEWS` from the release itself, because the web server of GNU's repositories is often overloaded. */
export async function readGnuNotes(
  homepage: string | null,
  version: string,
): Promise<string> {
  const project = GNU_HOMEPAGE.exec(homepage ?? "")?.[1];
  if (!project) {
    return "";
  }

  try {
    const response = await request(
      `${GNU_MIRROR}/${project}/${project}-${version}.tar.gz`,
    );
    const files = await new Bun.Archive(await response.blob()).files("*/NEWS");
    return (await files.values().next().value?.text()) ?? "";
  } catch {
    return "";
  }
}

/** Returns the commits between two releases of one series, which the kernel has instead of notes. */
export async function readKernelCommits(
  oldVersion: string,
  newVersion: string,
): Promise<Commit[]> {
  const [old, latest] = [oldVersion, newVersion].map(
    (version) => parseVersion(version)?.numbers ?? [],
  );
  const [major, minor, patch = 0] = latest!;
  const isSameSeries = old![0] === major && old![1] === minor;
  if (major === undefined || !isSameSeries) {
    return [];
  }

  const oldest = Math.max((old![2] ?? 0) + 1, patch - MAX_KERNEL_RELEASES + 1);
  const logs = await Promise.all(
    Array.from({ length: patch - oldest + 1 }, (_, index) =>
      fetchText(
        `https://cdn.kernel.org/pub/linux/kernel/v${major}.x/ChangeLog-${major}.${minor}.${oldest + index}`,
      ),
    ),
  );
  return logs.flatMap((log) =>
    Array.from(
      log.matchAll(
        /^commit (\w+)\n(?:\w.*\n)*\n((?: {4}.*\n?|\n(?! *commit))+)/gm,
      ),
      ([, id, message]) => ({
        id: id!,
        message: message!.replaceAll(/^ {4}/gm, "").trim(),
      }),
    ),
  );
}

/** Describes what a new series of the kernel brings. */
export function readKernelSeries(version: string): Promise<string> {
  const [major, minor] = parseVersion(version)?.numbers ?? [];
  return readPage(`https://kernelnewbies.org/Linux_${major}.${minor}`);
}

/** Names that Debian uses for the source of a package. */
const DEBIAN_NAMES: Record<string, string> = {
  bind: "bind9",
  "linux-pam": "pam",
  xz: "xz-utils",
};
const DEBIAN = "https://sources.debian.org";
const NOTES_FILE =
  /^(?:news|changes|changelog|release[-_]?notes|history)(?:\.(?:md|txt|rst))?$/i;

/**
 * Returns the release notes in Debian's copy of the source, for projects whose own website can't be read. Empty
 * unless Debian has the new version or a later one.
 */
export async function readDebianNotes(
  name: string,
  version: string,
): Promise<string> {
  const source = DEBIAN_NAMES[name] ?? name;
  try {
    const { versions } = await fetchJson<{ versions: { version: string }[] }>(
      `${DEBIAN}/api/src/${source}/`,
    );
    const packaged = versions.find(({ version: candidate }) => {
      const upstream = candidate.replace(/^\d+:/, "").replace(/[-+~].*$/, "");
      return (compareVersions(upstream, version) ?? -1) >= 0;
    });
    if (!packaged) {
      return "";
    }

    const { content } = await fetchJson<{ content: { name: string }[] }>(
      `${DEBIAN}/api/src/${source}/${packaged.version}/`,
    );
    const files = content.map((file) => file.name);
    // GNU projects have a NEWS file for users, next to a ChangeLog of every edit.
    const file =
      files.find((candidate) => /^news/i.test(candidate)) ??
      files.find((candidate) => NOTES_FILE.test(candidate));
    const area = source.startsWith("lib") ? source.slice(0, 4) : source[0];
    return file
      ? await fetchText(
          `${DEBIAN}/data/main/${area}/${source}/${packaged.version}/${file}`,
        )
      : "";
  } catch {
    return "";
  }
}

const ALPINE_DATABASES = ["main", "community"].map(
  (repository) => `https://secdb.alpinelinux.org/edge/${repository}.json`,
);

type Fixes = Map<string, Record<string, string[]>>;
let alpineFixes: Promise<Fixes> | undefined;

async function readAlpineFixes(): Promise<Fixes> {
  const databases = await Promise.all(
    ALPINE_DATABASES.map((url) =>
      fetchJson<{
        packages: {
          pkg: { name: string; secfixes: Record<string, string[]> };
        }[];
      }>(url).catch(() => ({ packages: [] })),
    ),
  );
  return new Map(
    databases.flatMap(({ packages }) =>
      packages.map(({ pkg }) => [pkg.name, pkg.secfixes] as const),
    ),
  );
}

const VULNERABILITIES = "https://api.osv.dev/v1/vulns";
const MAX_DESCRIBED = 20;
const MAX_DESCRIPTION_LENGTH = 300;

async function describeVulnerability(id: string): Promise<string> {
  // Debian's entries describe many that OSV doesn't have under their own id.
  for (const entry of [`DEBIAN-${id}`, id]) {
    try {
      const { details = "" } = await fetchJson<{ details?: string }>(
        `${VULNERABILITIES}/${entry}`,
      );
      if (details) {
        const text = details.replaceAll(/\s+/g, " ").trim();
        return `${id}: ${text.slice(0, MAX_DESCRIPTION_LENGTH)}`;
      }
    } catch {
      continue;
    }
  }
  return id;
}

/** Adds what each vulnerability is about, which often says what it takes to be affected. */
export function describeVulnerabilities(ids: string[]): Promise<string[]> {
  return Promise.all(
    ids.map((id, index) =>
      index < MAX_DESCRIBED ? describeVulnerability(id) : id,
    ),
  );
}

/** Returns the vulnerabilities fixed between two versions, as Alpine Linux records them. */
export async function readFixedVulnerabilities(
  name: string,
  oldVersion: string,
  newVersion: string,
): Promise<string[]> {
  alpineFixes ??= readAlpineFixes();
  const fixes = (await alpineFixes).get(name) ?? {};
  return Object.entries(fixes)
    .filter(([version]) =>
      isBetween(version.replace(/[-_].*$/, ""), oldVersion, newVersion),
    )
    .flatMap(([, vulnerabilities]) => vulnerabilities);
}
