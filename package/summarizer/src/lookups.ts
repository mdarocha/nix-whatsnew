/** Lets the model look things up in what is already loaded. The texts it reads are untrusted, so it can't do more. */
import { type } from "@oh-my-pi/omptype";
import type { Lookup } from "./model.ts";

const MAX_RESULT_LENGTH = 5000;
const MAX_ENTRY_LENGTH = 1200;

const updateSearch = type({ id: "number", terms: "string[]" });
const systemSearch = type({ terms: "string[]" });

/** Returns the entries that contain any of the terms, up to a size. */
export function searchEntries(entries: string[], terms: string[]): string {
  const wanted = terms
    .map((term) => term.trim().toLowerCase())
    .filter((term) => term.length > 1);
  const found = entries.filter((entry) => {
    const text = entry.toLowerCase();
    return wanted.some((term) => text.includes(term));
  });
  if (found.length === 0) {
    return "Nothing found.";
  }

  const shown: string[] = [];
  let length = 0;
  for (const entry of found) {
    const text = entry.slice(0, MAX_ENTRY_LENGTH);
    length += text.length;
    if (length > MAX_RESULT_LENGTH) {
      break;
    }
    shown.push(text);
  }
  const hidden = found.length - shown.length;
  if (hidden > 0) {
    shown.push(`[${hidden} more matches, use narrower terms]`);
  }
  return shown.join("\n");
}

export function makeLookups(
  updates: { id: number; entries: string[] }[],
  facts: string[],
): Lookup[] {
  return [
    {
      name: "search_update",
      description:
        "Finds the entries about one update, in its full release notes, commits and diff, that contain any of the terms. Ignores case.",
      parameters: updateSearch,
      execute: ({ id, terms }: typeof updateSearch.infer) => {
        const update = updates.find((candidate) => candidate.id === id);
        return update ? searchEntries(update.entries, terms) : "Unknown id.";
      },
    },
    {
      name: "search_systems",
      description:
        "Finds options with their values, enabled modules, services, devices, file systems and changed packages of the systems that contain any of the terms. Ignores case.",
      parameters: systemSearch,
      execute: ({ terms }: typeof systemSearch.infer) =>
        searchEntries(facts, terms),
    },
  ];
}
