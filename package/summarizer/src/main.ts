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
import { fitBlocks, mentionsSecurity } from "./notes.ts";
import {
  type Budget,
  type Focus,
  type PackageUpdate,
  readPackageNotes,
} from "./packages.ts";
import { PROMPT } from "./prompts.ts";
import {
  describeSystems,
  matchUsed,
  mentionedSettings,
  type System,
} from "./systems.ts";

/** Of the updates in it, in characters. */
const MAX_PROMPT_LENGTH = 24_000;
const MAX_CHANGES_LENGTH = 16_000;
const PARALLEL_READS = 16;
const PARALLEL_PROMPTS = 6;
/** Models can answer in the wrong format. */
const MAX_ATTEMPTS = 2;
const MAX_LINES = 5;

// Twice as much didn't make the summaries better, and half as much lost important changes.
const PACKAGE_BUDGET: Budget = { notes: 2500, commits: 1500, patches: 1500 };
const INPUT_BUDGET: Budget = { notes: 5000, commits: 2000, patches: 3000 };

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
  /** Names of the packages in the report. */
  listed: string[];
}

type Update = { id: number } & Record<string, unknown>;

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
  prompt: string,
  data: unknown,
): Promise<Summary[]> {
  let failure: unknown;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      return await summarize(prompt, data);
    } catch (error) {
      failure = error;
    }
  }
  console.error(
    `warning: some updates were not summarized: ${firstLine(failure)}`,
  );
  return [];
}

/** Fills prompts up to a size, because each of them repeats the instructions and the systems. */
function packPrompts(updates: Update[]): Update[][] {
  const prompts: { updates: Update[]; length: number }[] = [];
  for (const update of updates) {
    const { length } = JSON.stringify(update);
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
  const checks = new Map(
    updates.map((update) => [update.id, quoteCheck(update)]),
  );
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

/** Reads what there is to know about every update, or undefined where there is nothing. */
function readUpdates(request: Request): Promise<(object | undefined)[]> {
  const { packages, inputs, systems, listed } = request;
  const focus: Focus = {
    terms: matchUsed(systems, []),
    drivers: systems.flatMap(({ drivers }) => drivers),
  };
  const inputTerms = matchUsed(systems, listed);

  const readers = [
    ...packages.map((update) => async () => {
      const notes = await readPackageNotes(update, PACKAGE_BUDGET, focus);
      const usedBy = update.systems.flatMap(({ name, modules }) =>
        modules
          ? [
              `${name ?? "system"}: ${modules.join(" ") || "only installed, no module runs it"}`,
            ]
          : [],
      );
      return (
        notes && {
          package: update.name,
          description: update.description,
          ...(usedBy.length > 0 && { usedBy }),
          ...notes,
        }
      );
    }),
    ...inputs.map((update) => async () => {
      const notes = await readInputNotes(
        update,
        systems,
        INPUT_BUDGET,
        inputTerms,
      );
      return (
        notes && {
          flakeInput: update.name,
          ...notes,
          ...(notes.majorUpdates && { listed }),
        }
      );
    }),
  ];
  return mapParallel(readers, PARALLEL_READS, async (read) => {
    const notes = await read();
    if (!notes) {
      return undefined;
    }

    const settings = mentionedSettings(systems, JSON.stringify(notes));
    return {
      ...notes,
      ...(Object.keys(settings).length > 0 && { settings }),
      ...(mentionsSecurity(notes) && { mentionsSecurity: true }),
    };
  });
}

async function answer(request: Request): Promise<Answer | null> {
  const summarize = await openModel();
  if (!summarize) {
    return null;
  }

  const { packages, inputs, configurations, systems } = request;
  const nixpkgs = inputs.findIndex(isNixpkgs);
  const [notes, dependencies] = await Promise.all([
    readUpdates(request),
    nixpkgs < 0 ? [] : readDependencies(systems),
  ]);
  const known = [...packages, ...inputs];
  const updates: Update[] = [
    ...known.flatMap(({ old, new: latest }, id) =>
      notes[id] ? [{ id, old, new: latest, ...notes[id] }] : [],
    ),
    ...dependencies.map((dependency, index) => ({
      id: known.length + index,
      ...dependency,
    })),
    ...configurations.map(({ name, changes }, index) => ({
      id: known.length + dependencies.length + index,
      configuration: name ?? "system",
      changes: fitBlocks(changes, MAX_CHANGES_LENGTH),
    })),
  ];
  const summaries = await mapParallel(
    packPrompts(updates),
    PARALLEL_PROMPTS,
    (updates) =>
      askModel(summarize, PROMPT, {
        systems: describeSystems(systems),
        updates,
      }),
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
