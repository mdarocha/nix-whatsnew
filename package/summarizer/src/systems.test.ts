import { expect, test } from "bun:test";
import {
  mentionedSettings,
  type System,
  unusedModuleCheck,
} from "./systems.ts";

const system: System = {
  name: "home",
  modules: ["services.cat"],
  options: {
    "boot.cat.door.sizes": "[1, 2]",
    "boot.cat.name": "Tom",
    "programs.dog.enable": "true",
  },
  moduleFiles: [],
  drivers: [],
  closure: {},
};

test("notes only about modules that are off are left out", () => {
  const isUnused = unusedModuleCheck([system]);
  expect(isUnused("`services.bird.enable` needs a cage.")).toBeTrue();
  expect(isUnused("(if config.programs.bird.enable) It sings.")).toBeTrue();
  expect(isUnused("`services.bird` now eats like `services.cat`.")).toBeFalse();
  expect(isUnused("`programs.dog.leash` was removed.")).toBeFalse();
  expect(isUnused("Everything is faster.")).toBeFalse();
});

test("the options tell what is on when the manifest doesn't have the modules", () => {
  const isUnused = unusedModuleCheck([{ ...system, modules: null }]);
  expect(isUnused("`services.bird.enable` needs a cage.")).toBeTrue();
  expect(isUnused("`programs.dog.leash` was removed.")).toBeFalse();
});

test("only settings that an update mentions are shown", () => {
  expect(mentionedSettings([system], "Set `boot.cat.door.sizes`.")).toEqual({
    home: ["boot.cat.door.sizes = [1, 2]"],
  });
  expect(mentionedSettings([system], "boot.cat is new")).toEqual({});
});
