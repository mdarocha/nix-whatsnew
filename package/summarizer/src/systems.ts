/** What the systems consist of, to tell which changes matter to them. */

export interface System {
  name: string | null;
  /** Null when the manifest is from a version of whatsnew that didn't save them. */
  modules: string[] | null;
  /** The options set in the flake, with their values cut to one short line. */
  options: Record<string, string>;
  moduleFiles: string[];
  /** Null for Home Manager, and for manifests that don't have it yet. */
  machine: {
    devices: string[];
    kernelModules: string[];
    fileSystems: Record<string, string>;
    services: string[];
  } | null;
  /** The old and new versions of everything that differs, down to the dependencies. */
  closure: Record<string, [string[], string[]]>;
  /** What needs each installed version of the packages in `closure`. Empty when the system isn't built. */
  installed: Record<string, Record<string, string[]>>;
  /** What the installed versions of the packages in `closure` refer to. */
  dependencies: Record<string, string[]>;
}

/** Enough to tell which parts of a system are configured, such as `services.nginx`. */
const OPTION_DEPTH = 2;

function label({ name }: System): string {
  return name ?? "system";
}

/** What the model always gets to see of the systems. */
export function describeSystems(systems: System[]): object[] {
  return systems.map((system) => {
    const { modules, options, machine } = system;
    const parts = Object.keys(options).map((option) =>
      option.split(".").slice(0, OPTION_DEPTH).join("."),
    );
    const description = {
      enabledModules: modules?.join(" "),
      // The names of enabled modules say more.
      configuredOptions: [...new Set(parts)]
        .filter((part) => !modules?.some((module) => module.startsWith(part)))
        .join(" "),
      devices: machine?.devices.join("; "),
      kernelModules: machine?.kernelModules.join(" "),
      fileSystems: Object.entries(machine?.fileSystems ?? {})
        .map(([path, type]) => `${path} ${type}`)
        .join(", "),
      services: machine?.services.join(" "),
    };
    // What isn't known has to be missing, because the model takes an empty list for none.
    return {
      name: label(system),
      ...Object.fromEntries(
        Object.entries(description).filter(([, value]) => value),
      ),
    };
  });
}

/** Returns what needs each installed version of a package, by system. */
export function describeInstalled(
  systems: System[],
  name: string,
): Record<string, string> {
  return Object.fromEntries(
    systems.flatMap((system) => {
      const versions = Object.entries(system.installed[name] ?? {});
      return versions.length > 0
        ? [
            [
              label(system),
              versions
                .map(
                  ([version, dependents]) =>
                    `${version} needed by ${dependents.join(", ") || "nothing else"}`,
                )
                .join("; "),
            ],
          ]
        : [];
    }),
  );
}

/** Returns what a package refers to, by system. Without a built system there is no `builtWith`, not an empty one. */
export function describeDependencies(
  systems: System[],
  name: string,
): { builtWith?: Record<string, string> } {
  const known = systems.flatMap((system) => {
    const dependencies = system.dependencies[name];
    return dependencies ? [[label(system), dependencies.join(" ")]] : [];
  });
  return known.length > 0 ? { builtWith: Object.fromEntries(known) } : {};
}

const MAX_SETTINGS = 12;

/** Returns the options that a text mentions, with their values, by system. Shows the model what is already set. */
export function mentionedSettings(
  systems: System[],
  text: string,
): Record<string, string[]> {
  const isMentioned = (option: string) => {
    const parts = option.split(".");
    // The text can name a group of options.
    return parts.some(
      (_, index) =>
        index >= OPTION_DEPTH &&
        text.includes(parts.slice(0, index + 1).join(".")),
    );
  };
  return Object.fromEntries(
    systems.flatMap((system) => {
      const settings = Object.entries(system.options)
        .filter(([option]) => isMentioned(option))
        .slice(0, MAX_SETTINGS)
        .map(([option, value]) => `${option} = ${value}`);
      return settings.length > 0 ? [[label(system), settings]] : [];
    }),
  );
}

/** Lists everything known about the systems, one fact on a line, for the model to search. */
export function systemFacts(systems: System[]): string[] {
  return systems.flatMap((system) => {
    const { modules, options, machine, installed } = system;
    return [
      ...(modules ?? []).map((module) => `enabled module ${module}`),
      ...Object.entries(options).map(([name, value]) => `${name} = ${value}`),
      ...(machine
        ? [
            ...machine.services.map((name) => `service ${name}`),
            ...machine.devices.map((device) => `device ${device}`),
            ...machine.kernelModules.map((name) => `kernel module ${name}`),
            ...Object.entries(machine.fileSystems).map(
              ([path, type]) => `file system ${path} is ${type}`,
            ),
          ]
        : []),
      ...Object.keys(installed).map(
        (name) =>
          `package ${name}: ${describeInstalled([system], name)[label(system)]}`,
      ),
    ].map((fact) => `${label(system)}: ${fact}`);
  });
}
