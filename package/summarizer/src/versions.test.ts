import { expect, test } from "bun:test";
import { compareVersions, findTag, tagsBetween } from "./versions.ts";

test.each([
  ["1.10", "1.9", 1],
  ["v2.0", "2.0.0", 0],
  ["curl-8_24_0", "8.24.0", 0],
  ["refs/tags/2.13.2", "2.13.3", -1],
  ["2.0-rc1", "2.0", undefined],
])("compares %s with %s", (a, b, sign) => {
  const order = compareVersions(a, b);
  expect(order && Math.sign(order)).toBe(sign);
});

test("an update goes through the releases after the old one, without drafts of them or other projects", () => {
  const tags = [
    "v3.0",
    "v2.0",
    "app-v1.6",
    "v2.0-rc1",
    "v1.5",
    "v1.10",
    "v1.0",
  ];
  expect(tagsBetween(tags, "1.0", "2.0")).toEqual(["v2.0", "v1.10", "v1.5"]);
});

test("a version without a tag has no releases", () => {
  expect(findTag(["v1.0"], "2.0")).toBeUndefined();
  expect(tagsBetween(["nightly"], "1.0", "2.0")).toEqual([]);
});
