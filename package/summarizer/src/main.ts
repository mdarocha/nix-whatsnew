/**
 * Reads updates of packages and flake inputs as JSON from standard input, and prints one list of lines for
 * each, empty when there is nothing to say about it. Prints `null` when omp has no model to ask.
 */
import { MAX_EXCERPT_LENGTH, readChangelog, type Update } from "./changelog.ts";
import { type InputUpdate, readInputNotes } from "./inputs.ts";
import { openModel, type Summarize, type Summary } from "./model.ts";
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

interface Answer {
  packages: string[][];
  inputs: string[][];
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
    } else {
      prompts.push([excerpt]);
      length = excerpt.changelog.length;
    }
  }
  return prompts;
}

/** Leaves out the updates of a prompt that fails. */
async function askModel(
  summarize: Summarize,
  prompt: string,
  data: unknown,
): Promise<Summary[]> {
  try {
    return await summarize(prompt, data);
  } catch (error) {
    console.error(
      `warning: some updates were not summarized: ${firstLine(error)}`,
    );
    return [];
  }
}

/** Lists the lines of the updates in order. The id of an update is its index. */
function linesByUpdate(
  updates: unknown[],
  summaries: Summary[],
  maxLines: number,
): string[][] {
  const lines = new Map(
    summaries.map((summary) => [summary.id, summary.lines]),
  );
  return updates.map((_, id) => lines.get(id)?.slice(0, maxLines) ?? []);
}

async function summarizePackages(
  updates: Update[],
  summarize: Summarize,
): Promise<string[][]> {
  const changelogs = await mapParallel(updates, PARALLEL_READS, readChangelog);
  const excerpts = updates
    .map((update, id) => ({ id, ...update, changelog: changelogs[id]! }))
    .filter(({ changelog }) => changelog);

  const summaries = await mapParallel(
    splitIntoPrompts(excerpts),
    PARALLEL_PROMPTS,
    (prompt) => askModel(summarize, PACKAGES_PROMPT, prompt),
  );
  return linesByUpdate(updates, summaries.flat(), MAX_LINES);
}

async function summarizeInputs(
  { updates, systems, listed }: Request["inputs"],
  summarize: Summarize,
): Promise<string[][]> {
  if (updates.length === 0) {
    return [];
  }

  const notes = await Promise.all(updates.map(readInputNotes));
  const inputs = updates.map((update, id) => ({ id, ...update, ...notes[id] }));
  const summaries = await askModel(summarize, INPUTS_PROMPT, {
    inputs,
    systems,
    listed,
  });
  return linesByUpdate(updates, summaries, MAX_INPUT_LINES);
}

async function answer({ packages, inputs }: Request): Promise<Answer | null> {
  const summarize = await openModel();
  if (!summarize) {
    return null;
  }

  const [packageLines, inputLines] = await Promise.all([
    summarizePackages(packages, summarize),
    summarizeInputs(inputs, summarize),
  ]);
  return { packages: packageLines, inputs: inputLines };
}

try {
  const summaries = await answer(await Bun.stdin.json());
  await Bun.write(Bun.stdout, JSON.stringify(summaries));
} catch (error) {
  console.error(`warning: could not log in to a model: ${firstLine(error)}`);
  process.exit(1);
}
// The credential store keeps timers running.
process.exit();
