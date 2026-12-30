"""Asks omp's model what the updates of packages and flake inputs change."""

import json
import os
import subprocess

from whatsnew.entries import ADDED, CHANGED, REMOVED, SummaryLine
from whatsnew.options import fit, merge_definitions, summarize

SUMMARIZER = "WHATSNEW_SUMMARIZER"
TIMEOUT_SECONDS = 300
MAX_VALUE_LENGTH = 100
CHANGE_WIDTH = 120
# A rewritten script or firewall is worth reading, unlike in the report.
MAX_CHANGED_LINES = 120
MAX_DEPENDENTS = 12


def web_address(url):
    return url if (url or "").startswith("https://") else None


def describe_installed(comparison):
    """Returns what needs each version of the packages that differ, which also shows old versions that stay."""

    def shorten(names):
        hidden = len(names) - MAX_DEPENDENTS
        return [*sorted(names)[:MAX_DEPENDENTS], *([f"and {hidden} more"] if hidden > 0 else [])]

    dependents, _ = comparison.references
    return {
        name: {version: shorten(names) for version, names in sorted(dependents[name].items())}
        for name in comparison.closure_changes
        if name in dependents
    }


def describe_dependencies(comparison):
    """Returns what each package that differs refers to, which shows the optional features it's built with."""
    _, dependencies = comparison.references
    return {name: sorted(dependencies[name]) for name in comparison.closure_changes if name in dependencies}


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
        "machine": manifest.get("machine"),
        "closure": comparison.closure_changes,
        "installed": describe_installed(comparison),
        "dependencies": describe_dependencies(comparison),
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


def describe_option(entry):
    # A model takes a leading `-` for a list item, and what was removed for what was added.
    name = f"{entry.name} and {entry.more} more" if entry.more else entry.name
    if entry.kind is ADDED:
        return f"added {name} = {entry.detail.plain}"
    if entry.kind is REMOVED:
        return f"removed {name}, which was {entry.detail.plain}"
    return "\n  ".join([f"changed {name}: {entry.detail.plain}", *(line.plain for line in entry.lines)])


def describe_changes(comparison):
    """Returns the changed options as the report shows them, with the packages that come and go."""
    packages = [
        f"{'added' if entry.kind is ADDED else 'removed'} package {entry.name}: {entry.description}"
        for entry in comparison.packages.entries
        if entry.kind is not CHANGED
    ]
    options = comparison.options(CHANGE_WIDTH, max_lines=MAX_CHANGED_LINES).entries
    return {"name": comparison.name, "changes": packages + list(map(describe_option, options))} if options else None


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


def request_summaries(report, with_overviews=False):
    """Returns what a model says about the report as `SummaryLine`s: about the updates by `Update`, and optionally
    about the changed options by configuration.
    """
    packages = package_updates(report)
    repositories = {entry.update: entry.url for entry in report.inputs.entries if entry.update}
    configurations = list(filter(None, map(describe_changes, report.comparable))) if with_overviews else []
    if not packages and not repositories and not configurations:
        return {}, {}

    answer = ask(
        {
            "packages": list(packages.values()),
            "inputs": [{**update._asdict(), "repository": url} for update, url in repositories.items()],
            "configurations": configurations,
            "systems": [describe_system(comparison) for comparison in report.comparable],
        }
    )
    if answer is None:
        return {}, {}

    names = {comparison.name for comparison in report.comparable}

    def summary_line(line):
        systems = names.intersection(line["systems"])
        return SummaryLine(printable(line["text"]), line["kind"], sorted(systems) if systems != names else [])

    updates = zip([*packages, *repositories], answer["packages"] + answer["inputs"], strict=True)
    return (
        {update: [summary_line(line) for line in lines] for update, lines in updates},
        {
            configuration["name"]: [summary_line({**line, "systems": []}) for line in lines]
            for configuration, lines in zip(configurations, answer["configurations"], strict=True)
        },
    )
