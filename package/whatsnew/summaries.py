"""Asks omp's model what the updates of packages and flake inputs change."""

import json
import os
import subprocess

from whatsnew.changes import package_section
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


def find_input_updates(old, new):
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


def find_listed_packages(comparisons):
    """Returns the names of the packages that the report shows on their own."""
    return {
        entry.name
        for comparison in comparisons
        for entry in package_section(comparison.old["packages"], comparison.new["packages"], {}).entries
    }


def describe_system(comparison, listed):
    """Returns what the model needs to tell which changes of the inputs matter to this system."""
    packages = [
        f"{name}: {', '.join(old) or 'none'} → {', '.join(new) or 'none'}"
        for name, (old, new) in compare_closures(*comparison.closures).items()
        if name not in listed
    ]
    modules = {".".join(name.split(".")[:MODULE_DEPTH]) for name in comparison.new["options"]}
    return {"name": comparison.name, "packages": packages, "modules": sorted(modules)}


def describe_inputs(report):
    updates = find_input_updates(*report.inputs)
    if not updates:
        return {"updates": []}

    listed = find_listed_packages(report.comparable)
    return {
        "updates": updates,
        "systems": [describe_system(comparison, listed) for comparison in report.comparable],
        "listed": sorted(listed),
    }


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


def add_summaries(report):
    """Adds the summaries to the report. Returns whether that worked, or omp isn't set up."""
    # Asks only once about the updates that several configurations share.
    packages = {
        json.dumps(update): update for comparison in report.comparable for update in find_package_updates(comparison)
    }
    inputs = describe_inputs(report)
    if not packages and not inputs["updates"]:
        return True

    answer = ask({"packages": list(packages.values()), "inputs": inputs})
    if not answer:
        return answer is None

    def match(keys, summaries):
        return {key: [printable(line) for line in lines] for key, lines in zip(keys, summaries, strict=True) if lines}

    report.input_summaries = match((update["name"] for update in inputs["updates"]), answer["inputs"])
    package_summaries = match(packages, answer["packages"])
    for comparison in report.comparable:
        comparison.package_summaries = {
            update["name"]: package_summaries[key]
            for update in find_package_updates(comparison)
            if (key := json.dumps(update)) in package_summaries
        }
    return True
