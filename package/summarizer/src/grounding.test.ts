import { expect, test } from "bun:test";
import { quoteCheck } from "./grounding.ts";

const isQuoted = quoteCheck({
  releaseNotes: "- Cats now `purr`\n  when *fed*.",
  fixedVulnerabilities: ["CVE-2026-1", "CVE-2026-2"],
});

test.each([
  "Cats now purr when fed",
  "cats now ... when fed",
  'fixedVulnerabilities":["CVE-2026-1"',
])("%s is a quote", (quote) => {
  expect(isQuoted(quote)).toBeTrue();
});

test.each(["Cats now bark when fed", "Cats now purr ... and bark", "", "now"])(
  "%p is no quote",
  (quote) => {
    expect(isQuoted(quote)).toBeFalse();
  },
);
