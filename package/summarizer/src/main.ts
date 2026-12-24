/**
 * Reads updates of packages and flake inputs as JSON from standard input, and prints one list of lines for
 * each, empty when there is nothing to say about it. Prints `null` when omp has no model to ask.
 */
import { MAX_EXCERPT_LENGTH, readChangelog, type Update } from "./changelog.ts";
import { type InputUpdate, readInputNotes } from "./inputs.ts";
import { openModel, type Summarize } from "./model.ts";
import { INPUTS_PROMPT, PACKAGES_PROMPT } from "./prompts.ts";

const PACKAGES_PER_PROMPT = 8;
// About 40,000 tokens, well within the context of small models.
const MAX_PROMPT_LENGTH = 1.2 * MAX_EXCERPT_LENGTH;
const PARALLEL_READS = 16;
const PARALLEL_PROMPTS = 6;
const MAX_LINES = 5;
const MAX_INPUT_LINES = 6;

interface ChangelogExcerpt extends Update {
  id: number;
}

/** What one configuration consists of, to tell which changes of the inputs matter. */
interface System {
  name: string | null;
  packages: string[];
  modules: string[];
}

interface Request {
  packages: Update[];
  inputs: { updates: InputUpdate[]; systems: System[]; listed: string[] };
}

function firstLine(error: unknown): string {
  return String(error).split("\n", 1).join();
}

/** Runs a few at a time. */
async function forEachParallel<T>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      await run(item);
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
}

async function readChangelogs(updates: Update[]): Promise<ChangelogExcerpt[]> {
  const changelogs = updates.map(() => "");
  await forEachParallel(
    [...updates.entries()],
    PARALLEL_READS,
    async ([id, update]) => {
      changelogs[id] = await readChangelog(update);
    },
  );
  return updates
    .map((update, id) => ({ id, ...update, changelog: changelogs[id]! }))
    .filter(({ changelog }) => changelog);
}

function splitIntoPrompts(excerpts: ChangelogExcerpt[]): ChangelogExcerpt[][] {
  const prompts: ChangelogExcerpt[][] = [];
  let length = 0;
  for (const excerpt of excerpts) {
    const prompt = prompts.at(-1);
    length += excerpt.changelog.length;
    if (
      prompt &&
      prompt.length < PACKAGES_PER_PROMPT &&
      length <= MAX_PROMPT_LENGTH
    ) {
      prompt.push(excerpt);
      continue;
    }

    prompts.push([excerpt]);
    length = excerpt.changelog.length;
  }
  return prompts;
}

/** Returns the lines for each of `count` updates. Leaves them empty when the model fails. */
async function askModel(
  summarize: Summarize,
  prompt: string,
  data: unknown,
  count: number,
  maxLines: number,
): Promise<string[][]> {
  const summaries = Array.from({ length: count }, (): string[] => []);
  try {
    for (const { id, lines } of await summarize(prompt, data)) {
      if (id in summaries) {
        summaries[id] = lines.slice(0, maxLines);
      }
    }
  } catch (error) {
    console.error(
      `warning: some updates were not summarized: ${firstLine(error)}`,
    );
  }
  return summaries;
}

async function summarizePackages(
  updates: Update[],
  summarize: Summarize,
): Promise<string[][]> {
  const summaries = updates.map((): string[] => []);
  const prompts = splitIntoPrompts(await readChangelogs(updates));

  await forEachParallel(prompts, PARALLEL_PROMPTS, async (excerpts) => {
    const answers = await askModel(
      summarize,
      PACKAGES_PROMPT,
      excerpts.map((excerpt, id) => ({ ...excerpt, id })),
      excerpts.length,
      MAX_LINES,
    );
    for (const [index, { id }] of excerpts.entries()) {
      summaries[id] = answers[index]!;
    }
  });
  return summaries;
}

async function summarizeInputs(
  { updates, systems, listed }: Request["inputs"],
  summarize: Summarize,
): Promise<string[][]> {
  if (updates.length === 0) {
    return [];
  }

  const inputs = await Promise.all(
    updates.map(async (update, id) => ({
      id,
      ...update,
      ...(await readInputNotes(update)),
    })),
  );
  return askModel(
    summarize,
    INPUTS_PROMPT,
    { inputs, systems, listed },
    updates.length,
    MAX_INPUT_LINES,
  );
}

async function openModelOrExit(): Promise<Summarize | undefined> {
  try {
    return await openModel();
  } catch (error) {
    console.error(`warning: could not log in to a model: ${firstLine(error)}`);
    process.exit(1);
  }
}

const { packages, inputs }: Request = await Bun.stdin.json();
const summarize = await openModelOrExit();
const summaries =
  summarize &&
  (await Promise.all([
    summarizePackages(packages, summarize),
    summarizeInputs(inputs, summarize),
  ]));
await Bun.write(
  Bun.stdout,
  JSON.stringify(
    summaries ? { packages: summaries[0], inputs: summaries[1] } : null,
  ),
);
// The credential store keeps timers running.
process.exit();
