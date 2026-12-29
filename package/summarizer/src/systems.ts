/** What the systems use, to tell which changes matter to them. */

export interface System {
  name: string | null;
  /** Null when the manifest is from a version of whatsnew that didn't save them. */
  modules: string[] | null;
  /** The options set in the flake, with their values cut to one short line. */
  options: Record<string, string>;
  moduleFiles: string[];
  drivers: string[];
  /** The old and new versions of everything that differs, down to the dependencies. */
  closure: Record<string, [string[], string[]]>;
}

const MIN_TERM_LENGTH = 4;
/** Parts of option names that say nothing on their own. */
const GENERIC = new Set([
  "auto",
  "boot",
  "command",
  "config",
  "enable",
  "environment",
  "extra",
  "hardware",
  "network",
  "networking",
  "package",
  "packages",
  "programs",
  "security",
  "server",
  "service",
  "services",
  "settings",
  "system",
  "users",
]);

function matchWords(words: Iterable<string>): RegExp | undefined {
  const names = [...new Set(words)].filter(
    (word) =>
      word.length >= MIN_TERM_LENGTH && !GENERIC.has(word.toLowerCase()),
  );
  return names.length > 0
    ? new RegExp(
        `(?<![\\w-])(?:${names.map((name) => RegExp.escape(name)).join("|")})(?![\\w-])`,
        "i",
      )
    : undefined;
}

/** Enough to tell which parts of a system are configured, such as `services.nginx`. */
const OPTION_DEPTH = 2;
const MAX_SETTINGS = 15;
const MODULE_NAME = /(?<!\w|(?<!\bconfig)\.)(?:services|programs)\.[\w-]+/g;
const OPTION_NAME = /[a-zA-Z][\w-]*(?:\.[\w-]+)+/g;

/** Matches the names of the modules and options that the systems use, and of the packages in the report. */
export function matchUsed(
  systems: System[],
  packages: string[],
): RegExp | undefined {
  const names = systems.flatMap(({ modules, options }) => [
    ...(modules ?? []),
    ...Object.keys(options),
  ]);
  return matchWords([
    ...names.flatMap((name) => name.split(".").slice(0, 3)),
    ...packages,
  ]);
}

/**
 * Returns a check for notes that are only about modules none of the systems use. Modules that are on by default count
 * as unused too, because the manifests don't have them.
 */
export function unusedModuleCheck(
  systems: System[],
): (note: string) => boolean {
  if (systems.some(({ modules }) => modules === null)) {
    return () => false;
  }

  const used = systems.flatMap(({ modules, options }) => [
    ...modules!,
    ...Object.keys(options),
  ]);
  return (note) => {
    const named = [...new Set(note.match(MODULE_NAME))];
    return (
      named.length > 0 &&
      !named.some((module) =>
        used.some((name) => `${name}.`.startsWith(`${module}.`)),
      )
    );
  };
}

/** What the model gets to see of the systems. */
export function describeSystems(systems: System[]): object[] {
  return systems.map(({ name, modules, options, drivers }) => {
    const parts = Object.keys(options).map((option) =>
      option.split(".").slice(0, OPTION_DEPTH).join("."),
    );
    return {
      ...(name && { name }),
      ...(modules && { enabledModules: modules.join(" ") }),
      // The names of enabled modules say more.
      configuredOptions: [...new Set(parts)]
        .filter((part) => !modules?.some((module) => module.startsWith(part)))
        .join(" "),
      ...(drivers.length > 0 && { drivers: drivers.join(" ") }),
    };
  });
}

/** Returns the values of the options that a text mentions, by system. Without them, the model can't tell what is already set. */
export function mentionedSettings(
  systems: System[],
  text: string,
): Record<string, string[]> {
  const mentioned = [...new Set(text.match(OPTION_NAME))].filter(
    (name) => name.split(".").length > OPTION_DEPTH,
  );
  return Object.fromEntries(
    systems.flatMap(({ name, options }) => {
      const settings = Object.entries(options)
        .filter(([option]) =>
          mentioned.some(
            (other) => option === other || option.startsWith(`${other}.`),
          ),
        )
        .slice(0, MAX_SETTINGS)
        .map(([option, value]) => `${option} = ${value}`);
      return settings.length > 0 ? [[name ?? "system", settings]] : [];
    }),
  );
}
