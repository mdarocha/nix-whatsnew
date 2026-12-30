import { expect, test } from "bun:test";
import { searchEntries } from "./lookups.ts";

test("entries with any of the terms are found, whatever the case", () => {
  const entries = ["- Purrs.", "- Eats FISH.", "- Naps."];
  expect(searchEntries(entries, ["purr", "fish"])).toBe(
    "- Purrs.\n- Eats FISH.",
  );
  expect(searchEntries(entries, ["dog"])).toBe("Nothing found.");
});

test("a term that would match everything is ignored", () => {
  expect(searchEntries(["- Purrs."], ["", " ", "p"])).toBe("Nothing found.");
});

test("too many matches are counted", () => {
  const entries = Array.from({ length: 10 }, () => "purr ".repeat(200));
  const result = searchEntries(entries, ["purr"]);
  expect(result.length).toBeLessThan(5100);
  expect(result).toEndWith("[5 more matches, use narrower terms]");
});
