/**
 * Reads updates of packages and flake inputs as JSON from standard input, and prints one list of lines for
 * each, empty when there is nothing to say about it. Prints `null` when omp has no model to ask.
 */
import { postmortem } from "@oh-my-pi/pi-utils";
import { quoteCheck } from "./grounding.ts";
import {
  type InputUpdate,
  isNixpkgs,
  readDependencies,
  readInputNotes,
} from "./inputs.ts";
import {
  openModel,
  type Summarize,
  type Summary,
  type SummaryLine,
} from "./model.ts";
import { makeLookups } from "./lookups.ts";
import { outline } from "./notes.ts";
import {
  type Notes,
  type PackageUpdate,
  readPackageNotes,
} from "./packages.ts";
import { PROMPT, REVIEW } from "./prompts.ts";
import {
  describeDependencies,
  describeInstalled,
  describeSystems,
  mentionedSettings,
  type System,
  systemFacts,
} from "./systems.ts";

/** Of the updates in it, in characters. */
const MAX_PROMPT_LENGTH = 24_000;
const MAX_CHANGES_LENGTH = 16_000;
const PARALLEL_READS = 16;
const PARALLEL_PROMPTS = 6;
const MAX_LINES = 5;

/** How much of an update the model sees before it searches, in characters. A token has about four. */
interface Budget {
  releaseNotes: number;
  commits: number;
  diff: number;
  page: number;
}

const PACKAGE_BUDGET: Budget = {
  releaseNotes: 2500,
  commits: 1500,
  diff: 1500,
  page: 2500,
};
const INPUT_BUDGET: Budget = {
  releaseNotes: 6000,
  commits: 2000,
  // Commit messages alone don't show what a later commit undid.
  diff: 20_000,
  page: 2500,
};
const DEPENDENCY_BUDGET: Budget = {
  releaseNotes: 1500,
  commits: 600,
  diff: 0,
  page: 1200,
};
/** Of all titles of commits, when the commits themselves are too long. */
const MAX_TITLES_LENGTH = 20_000;

/** Most urgent first. */
const KINDS: SummaryLine["kind"][] = [
  "action",
  "security",
  "breaking",
  "change",
];

interface InstalledUpdate extends PackageUpdate {
  description: string | null;
  /** The systems that have the package, with the modules that run it, or null when the manifest doesn't say. */
  systems: { name: string | null; modules: string[] | null }[];
}

interface Request {
  packages: InstalledUpdate[];
  inputs: InputUpdate[];
  /** What a pull request changes in the configurations, one text for each option or package. */
  configurations: { name: string | null; changes: string[] }[];
  systems: System[];
}

interface Update {
  id: number;
  /** What the model gets to see at first. */
  shown: Record<string, unknown>;
  /** Everything there is to read about it. */
  entries: string[];
}

type Line = Pick<SummaryLine, "kind" | "text"> & { systems: string[] };

interface Answer {
  packages: Line[][];
  inputs: Line[][];
  configurations: Line[][];
}

function firstLine(error: unknown): string {
  return String(error).split("\n", 1).join();
}

/** Maps the items a few at a time. */
async function mapParallel<T, R>(
  items: T[],
  limit: number,
  map: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  const queue = items.entries();
  const worker = async () => {
    for (const [index, item] of queue) {
      results[index] = await map(item);
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}

/** Leaves out the updates of a prompt that fails. */
async function askModel(
  summarize: Summarize,
  updates: Update[],
  systems: System[],
): Promise<Summary[]> {
  const checks = quoteChecks(updates);
  try {
    return await summarize({
      prompt: PROMPT,
      review: REVIEW,
      data: {
        systems: describeSystems(systems),
        updates: updates.map(({ id, shown }) => ({ id, ...shown })),
      },
      lookups: makeLookups(updates, systemFacts(systems)),
      check: (summaries) => {
        const wrong = summaries.flatMap(({ id, lines }) =>
          lines
            .filter(({ quote }) => checks.get(id)?.(quote) === false)
            .map(({ quote }) => `${id}: ${quote}`),
        );
        return wrong.length > 0
          ? `These quotes are not in the data about their update. Copy the exact words, or drop the line, and report everything again:\n${wrong.join("\n")}`
          : undefined;
      },
    });
  } catch (error) {
    console.error(
      `warning: some updates were not summarized: ${firstLine(error)}`,
    );
    return [];
  }
}

function quoteChecks(
  updates: Update[],
): Map<number, (quote: string) => boolean> {
  return new Map(
    updates.map(({ id, shown, entries }) => [id, quoteCheck([shown, entries])]),
  );
}

/** Fills prompts up to a size, because each of them repeats the instructions and the systems. */
function packPrompts(updates: Update[]): Update[][] {
  const prompts: { updates: Update[]; length: number }[] = [];
  for (const update of updates) {
    const { length } = JSON.stringify(update.shown);
    const prompt = prompts.find(
      (candidate) => candidate.length + length <= MAX_PROMPT_LENGTH,
    );
    if (prompt) {
      prompt.updates.push(update);
      prompt.length += length;
    } else {
      prompts.push({ updates: [update], length });
    }
  }
  return prompts.map(({ updates }) => updates);
}

function byUrgency(a: Pick<Line, "kind">, b: Pick<Line, "kind">): number {
  return KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind);
}

/** Returns the lines whose quote is in the data, by the id of their update. */
function checkedLines(
  updates: Update[],
  summaries: Summary[],
): Map<number, Line[]> {
  const checks = quoteChecks(updates);
  return new Map(
    summaries.map(({ id, lines }) => [
      id,
      lines
        .filter(({ quote }) => checks.get(id)?.(quote))
        .toSorted(byUrgency)
        .slice(0, MAX_LINES)
        .map(({ kind, text, systems = [] }) => ({ kind, text, systems })),
    ]),
  );
}

/** Shortens the texts to the budget, and adds the settings that they mention. */
function present(notes: Notes, budget: Budget, systems: System[]): object {
  const settings = mentionedSettings(
    systems,
    Object.values(notes).flat().join("\n"),
  );
  const texts = Object.entries(notes).map(
    ([name, entries]: [string, string[]]) => [
      name,
      name in budget
        ? outline(
            entries,
            budget[name as keyof Budget],
            name === "commits" ? MAX_TITLES_LENGTH : undefined,
          )
        : entries,
    ],
  );
  return {
    ...Object.fromEntries(texts.filter(([, text]) => text!.length > 0)),
    ...(Object.keys(settings).length > 0 && { settings }),
  };
}

/** Reads what there is to know about every update, in order. Leaves out those where there is nothing. */
async function readUpdates(request: Request): Promise<Omit<Update, "id">[][]> {
  const { packages, inputs, systems } = request;
  const readers: (() => Promise<Omit<Update, "id">[]>)[] = [
    ...packages.map((update) => async () => {
      const notes = await readPackageNotes(update);
      const usedBy = update.systems.flatMap(({ name, modules }) =>
        modules
          ? [
              `${name ?? "system"}: ${modules.join(" ") || "only installed, no module runs it"}`,
            ]
          : [],
      );
      return notes
        ? [
            {
              shown: {
                package: update.name,
                old: update.old,
                new: update.new,
                description: update.description,
                ...(usedBy.length > 0 && { usedBy }),
                installed: describeInstalled(systems, update.name),
                ...describeDependencies(systems, update.name),
                ...present(notes, PACKAGE_BUDGET, systems),
              },
              entries: Object.values(notes).flat(),
            },
          ]
        : [];
    }),
    ...inputs.map((update) => async () => {
      const notes = await readInputNotes(update, systems);
      return notes
        ? [
            {
              shown: {
                flakeInput: update.name,
                old: update.old,
                new: update.new,
                ...present(notes, INPUT_BUDGET, systems),
              },
              entries: Object.values(notes).flat(),
            },
          ]
        : [];
    }),
  ];
  return mapParallel(readers, PARALLEL_READS, (read) => read());
}

async function answer(request: Request): Promise<Answer | null> {
  const summarize = await openModel();
  if (!summarize) {
    return null;
  }

  const { packages, inputs, configurations, systems } = request;
  const nixpkgs = inputs.findIndex(isNixpkgs);
  const [read, dependencies] = await Promise.all([
    readUpdates(request),
    nixpkgs < 0 ? [] : readDependencies(systems),
  ]);
  const known = [...packages, ...inputs];
  const updates: Update[] = [
    ...read.flatMap((found, id) => found.map((update) => ({ id, ...update }))),
    ...dependencies.map(({ name, old, new: latest, notes }, index) => ({
      id: known.length + index,
      shown: {
        library: name,
        old,
        new: latest,
        installed: describeInstalled(systems, name),
        ...describeDependencies(systems, name),
        ...present(notes, DEPENDENCY_BUDGET, systems),
      },
      entries: Object.values(notes).flat(),
    })),
    ...configurations.map(({ name, changes }, index) => ({
      id: known.length + dependencies.length + index,
      shown: {
        configuration: name ?? "system",
        changes: outline(changes, MAX_CHANGES_LENGTH),
      },
      entries: changes,
    })),
  ];
  const summaries = await mapParallel(
    packPrompts(updates),
    PARALLEL_PROMPTS,
    (updates) => askModel(summarize, updates, systems),
  );

  const lines = checkedLines(updates, summaries.flat());
  const all = known.map((_, id) => lines.get(id) ?? []);
  if (dependencies.length > 0) {
    // The report doesn't list them on their own.
    const index = packages.length + nixpkgs;
    all[index] = [
      ...all[index]!,
      ...dependencies.flatMap(
        (_, offset) => lines.get(known.length + offset) ?? [],
      ),
    ].toSorted(byUrgency);
  }
  return {
    packages: all.slice(0, packages.length),
    inputs: all.slice(packages.length),
    configurations: configurations.map(
      (_, index) => lines.get(known.length + dependencies.length + index) ?? [],
    ),
  };
}

try {
  const summaries = await answer(await Bun.stdin.json());
  await Bun.write(Bun.stdout, JSON.stringify(summaries));
} catch (error) {
  console.error(`warning: could not log in to a model: ${firstLine(error)}`);
  await postmortem.quit(1);
}
// The credential store keeps timers running, and sends the last usage report to the broker during the cleanup.
await postmortem.quit();
