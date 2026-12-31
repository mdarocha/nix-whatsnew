import { expect, test } from "bun:test";
import {
  describeDependencies,
  describeInstalled,
  describeSystems,
  mentionedSettings,
  type System,
  systemFacts,
} from "./systems.ts";

const system: System = {
  name: "home",
  modules: ["services.cat"],
  options: {
    "boot.cat.door.sizes": "[1, 2]",
    "boot.cat.name": "Tom",
    "services.cat.enable": "true",
  },
  moduleFiles: [],
  machine: {
    devices: ["camera: Cat cam, driver uvcvideo"],
    kernelModules: ["loop"],
    fileSystems: { "/": "btrfs" },
    services: ["cat"],
  },
  closure: {},
  installed: { toy: { "1.0": ["dog"], "2.0": [] } },
  dependencies: { toy: ["felt", "string"] },
};

test("the description has the machine, and options without their values", () => {
  expect(describeSystems([system])).toEqual([
    {
      name: "home",
      enabledModules: "services.cat",
      configuredOptions: "boot.cat",
      devices: "camera: Cat cam, driver uvcvideo",
      kernelModules: "loop",
      fileSystems: "/ btrfs",
      services: "cat",
    },
  ]);
});

test("a manifest without the machine is described by its options", () => {
  const older = { ...system, name: null, modules: null, machine: null };
  expect(describeSystems([older])).toEqual([
    { name: "system", configuredOptions: "boot.cat services.cat" },
  ]);
});

test("hardware that isn't known is left out", () => {
  const machine = {
    devices: [],
    kernelModules: ["loop"],
    fileSystems: {},
    services: [],
  };
  const [description] = describeSystems([{ ...system, machine }]);
  expect(description).toHaveProperty("kernelModules");
  expect(description).not.toHaveProperty("devices");
  expect(description).not.toHaveProperty("fileSystems");
});

test("a version that stays behind is shown with what needs it", () => {
  expect(describeInstalled([system], "toy")).toEqual({
    home: "1.0 needed by dog; 2.0 needed by nothing else",
  });
  expect(describeInstalled([system], "bone")).toEqual({});
});

test("a package is shown with what it refers to", () => {
  expect(describeDependencies([system], "toy")).toEqual({
    builtWith: { home: "felt string" },
  });
  expect(describeDependencies([system], "bone")).toEqual({});
});

test("facts can be searched line by line", () => {
  expect(systemFacts([system])).toEqual([
    "home: enabled module services.cat",
    "home: boot.cat.door.sizes = [1, 2]",
    "home: boot.cat.name = Tom",
    "home: services.cat.enable = true",
    "home: service cat",
    "home: device camera: Cat cam, driver uvcvideo",
    "home: kernel module loop",
    "home: file system / is btrfs",
    "home: package toy: 1.0 needed by dog; 2.0 needed by nothing else",
  ]);
});

test("only settings that an update mentions are shown", () => {
  expect(mentionedSettings([system], "Set `boot.cat.door.sizes`.")).toEqual({
    home: ["boot.cat.door.sizes = [1, 2]"],
  });
  expect(mentionedSettings([system], "boot.cat is new")).toEqual({});
});
