"""Asks omp's model what the updates of packages and flake inputs change."""

import json
import os
import subprocess

from whatsnew.closure import compare_closures
from whatsnew.links import input_repository

SUMMARIZER = "WHATSNEW_SUMMARIZER"
TIMEOUT_SECONDS = 300
# Enough to tell which modules a configuration uses, such as `services.nginx`.
MODULE_DEPTH = 2


def find_package_updates(comparison):
    """Returns the updated packages that have a changelog."""
    old, new = comparison.old["packages"], comparison.new["packages"]
    return [
        {"name": name, "old": old[name]["version"], "new": new[name]["version"], "changelog": new[name]["changelog"]}
        for name in sorted(old.keys() & new.keys(), key=str.casefold)
        if old[name]["version"] != new[name]["version"] and (new[name]["changelog"] or "").startswith("https://")
    ]


def find_input_updates(comparison):
    old, new = comparison.old["inputs"], comparison.new["inputs"]
    return [
        {
            "name": name,
            "repository": input_repository(new[name]),
            "old": old[name].get("rev"),
            "new": new[name].get("rev"),
        }
        for name in sorted(old.keys() & new.keys(), key=str.casefold)
        if old[name] != new[name]
    ]


def describe_system(comparison, inputs):
    """Returns what the model needs to tell which changes of the inputs matter to this system."""
    summarized = {update["name"] for update in find_package_updates(comparison)}
    packages = [
        f"{name}: {', '.join(old) or 'none'} → {', '.join(new) or 'none'}"
        for name, (old, new) in compare_closures(*comparison.closures).items()
        if name not in summarized
    ]
    modules = {".".join(name.split(".")[:MODULE_DEPTH]) for name in comparison.new["options"]}
    return {"inputs": inputs, "packages": packages, "modules": sorted(modules)}


def printable(line):
    # The text comes from a model that read a web page, so keep terminal escapes out.
    return "".join(character for character in line if character.isprintable())


def ask(request):
    try:
        result = subprocess.run(
            [os.environ[SUMMARIZER]],
            input=json.dumps(request),
            stdout=subprocess.PIPE,
            text=True,
            timeout=TIMEOUT_SECONDS,
            check=True,
        )
    except (subprocess.TimeoutExpired, subprocess.CalledProcessError):
        return {}
    return json.loads(result.stdout)


def by_name(updates, summaries):
    return {
        update["name"]: [printable(line) for line in lines]
        for update, lines in zip(updates, summaries, strict=True)
        if lines
    }


def add_summaries(comparisons):
    """Adds the summaries to the comparisons. Returns whether that worked, or omp isn't set up."""
    comparisons = [comparison for comparison in comparisons if not comparison.problem]
    package_updates = [find_package_updates(comparison) for comparison in comparisons]
    input_updates = [find_input_updates(comparison) for comparison in comparisons]

    # Asks only once about the updates that several configurations share.
    packages = list({json.dumps(update): update for updates in package_updates for update in updates}.values())
    systems = [
        describe_system(comparison, inputs)
        for comparison, inputs in zip(comparisons, input_updates, strict=True)
        if inputs
    ]
    if not packages and not systems:
        return True

    answer = ask({"packages": packages, "systems": systems})
    if not answer:
        return answer is None

    package_summaries = {json.dumps(update): lines for update, lines in zip(packages, answer["packages"], strict=True)}
    system_summaries = iter(answer["systems"])
    for comparison, updates, inputs in zip(comparisons, package_updates, input_updates, strict=True):
        comparison.package_summaries = by_name(updates, [package_summaries[json.dumps(update)] for update in updates])
        if inputs:
            comparison.input_summaries = by_name(inputs, next(system_summaries))
    return True
