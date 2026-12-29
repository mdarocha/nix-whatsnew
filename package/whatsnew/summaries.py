"""Asks omp's model what the updates of packages and flake inputs change."""

import json
import os
import subprocess

from whatsnew.closure import compare_closures
from whatsnew.entries import SummaryLine
from whatsnew.options import fit, merge_definitions, summarize

SUMMARIZER = "WHATSNEW_SUMMARIZER"
TIMEOUT_SECONDS = 300
MAX_VALUE_LENGTH = 100


def web_address(url):
    return url if (url or "").startswith("https://") else None


def describe_system(comparison):
    """Returns what tells which changes matter to this system. Older manifests don't have all of it."""
    manifest = comparison.new
    options = {
        name: fit(summarize(merge_definitions(definitions)), MAX_VALUE_LENGTH).plain
        for name, definitions in sorted(manifest["options"].items())
    }
    return {
        "name": comparison.name,
        "modules": manifest.get("modules"),
        "options": options,
        "moduleFiles": manifest.get("moduleFiles", []),
        "drivers": manifest.get("drivers", []),
        "closure": compare_closures(*comparison.closures),
    }


def package_updates(report):
    """Returns the updated packages by `Update`, which configurations can share."""
    updates = {}
    for comparison in report.comparable:
        for entry in comparison.packages.entries:
            if not entry.update:
                continue

            old, new = (side["packages"][entry.name] for side in (comparison.old, comparison.new))
            update = updates.setdefault(
                entry.update,
                {
                    **entry.update._asdict(),
                    "description": new["description"],
                    **{key: web_address(new[key]) for key in ("changelog", "homepage", "repository")},
                    "revisions": [old["rev"], new["rev"]],
                    "systems": [],
                },
            )
            update["systems"].append({"name": comparison.name, "modules": new.get("modules")})
    return updates


def ask(request):
    """Returns the lines about each update, or None when omp isn't set up."""
    result = subprocess.run(
        [os.environ[SUMMARIZER]],
        input=json.dumps(request),
        stdout=subprocess.PIPE,
        text=True,
        timeout=TIMEOUT_SECONDS,
        check=True,
    )
    return json.loads(result.stdout)


def printable(line):
    # The text comes from a model that read a web page, so keep terminal escapes out.
    return "".join(character for character in line if character.isprintable())


def request_summaries(report):
    """Returns what a model says about the updates in the report, as `SummaryLine`s by `Update`."""
    packages = package_updates(report)
    repositories = {entry.update: entry.url for entry in report.inputs.entries if entry.update}
    if not packages and not repositories:
        return {}

    answer = ask(
        {
            "packages": list(packages.values()),
            "inputs": [{**update._asdict(), "repository": url} for update, url in repositories.items()],
            "systems": [describe_system(comparison) for comparison in report.comparable],
            "listed": sorted({entry.name for comparison in report.comparable for entry in comparison.packages.entries}),
        }
    )
    if answer is None:
        return {}

    names = {comparison.name for comparison in report.comparable}

    def summary_line(line):
        systems = names.intersection(line["systems"])
        return SummaryLine(printable(line["text"]), line["kind"], sorted(systems) if systems != names else [])

    summaries = zip([*packages, *repositories], answer["packages"] + answer["inputs"], strict=True)
    return {update: [summary_line(line) for line in lines] for update, lines in summaries}
