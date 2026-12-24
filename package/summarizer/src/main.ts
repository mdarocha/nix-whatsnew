/**
 * Reads updates as JSON from standard input and prints one list of lines for each, empty when there is
 * nothing to say about it. Prints `null` when omp has no model to ask.
 */
import { MAX_EXCERPT_LENGTH, readChangelog, type Update } from "./changelog.ts";
import { type ChangelogExcerpt, openModel, type Summarize } from "./model.ts";

const PACKAGES_PER_PROMPT = 8;
// About 40,000 tokens, well within the context of small models.
const MAX_PROMPT_LENGTH = 1.2 * MAX_EXCERPT_LENGTH;
const PARALLEL_READS = 16;
const PARALLEL_PROMPTS = 6;
const MAX_LINES = 3;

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

async function summarizeUpdates(
  updates: Update[],
  summarize: Summarize,
): Promise<string[][]> {
  const summaries = updates.map((): string[] => []);
  const prompts = splitIntoPrompts(await readChangelogs(updates));

  await forEachParallel(prompts, PARALLEL_PROMPTS, async (prompt) => {
    try {
      for (const { id, lines } of await summarize(prompt)) {
        if (prompt.some((excerpt) => excerpt.id === id)) {
          summaries[id] = lines.slice(0, MAX_LINES);
        }
      }
    } catch (error) {
      console.error(
        `warning: some updates were not summarized: ${firstLine(error)}`,
      );
    }
  });
  return summaries;
}

async function openModelOrExit(): Promise<Summarize | undefined> {
  try {
    return await openModel();
  } catch (error) {
    console.error(`warning: could not log in to a model: ${firstLine(error)}`);
    process.exit(1);
  }
}

const updates: Update[] = await Bun.stdin.json();
const summarize = await openModelOrExit();
await Bun.write(
  Bun.stdout,
  JSON.stringify(summarize ? await summarizeUpdates(updates, summarize) : null),
);
// The credential store keeps timers running.
process.exit();
