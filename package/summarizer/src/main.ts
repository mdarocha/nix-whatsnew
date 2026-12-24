/**
 * Reads updates as JSON from standard input and prints one list of lines for each, empty when there is
 * nothing to say about it. Prints `null` when omp has no model to ask.
 */
import { readChangelog, type Update } from "./changelog.ts";
import { type ChangelogExcerpt, openModel, type Summarize } from "./model.ts";

const PACKAGES_PER_PROMPT = 8;
const PARALLEL_PROMPTS = 6;
const MAX_LINES = 3;

function firstLine(error: unknown): string {
  return String(error).split("\n", 1).join();
}

async function summarizeBatch(
  batch: [number, Update][],
  summarize: Summarize,
  summaries: string[][],
): Promise<void> {
  const excerpts = await Promise.all(
    batch.map(async ([id, update]): Promise<ChangelogExcerpt> => ({
      id,
      ...update,
      changelog: await readChangelog(update),
    })),
  );
  const readable = excerpts.filter(({ changelog }) => changelog);
  if (readable.length === 0) {
    return;
  }

  for (const { id, lines } of await summarize(readable)) {
    if (readable.some((excerpt) => excerpt.id === id)) {
      summaries[id] = lines.slice(0, MAX_LINES);
    }
  }
}

async function summarizeUpdates(
  updates: Update[],
  summarize: Summarize,
): Promise<string[][]> {
  const summaries = updates.map((): string[] => []);
  const batches = Array.from(
    { length: Math.ceil(updates.length / PACKAGES_PER_PROMPT) },
    (_, index) =>
      [...updates.entries()].slice(
        index * PACKAGES_PER_PROMPT,
        (index + 1) * PACKAGES_PER_PROMPT,
      ),
  );

  const worker = async () => {
    for (let batch = batches.shift(); batch; batch = batches.shift()) {
      try {
        await summarizeBatch(batch, summarize, summaries);
      } catch (error) {
        console.error(
          `warning: some updates were not summarized: ${firstLine(error)}`,
        );
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_PROMPTS }, worker));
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
