"""Asks omp's model what the updates of packages and flake inputs change."""

import json
import os
import subprocess

from whatsnew.closure import compare_closures

SUMMARIZER = "WHATSNEW_SUMMARIZER"
TIMEOUT_SECONDS = 300
# Enough to tell which modules a configuration uses, such as `services.nginx`.
MODULE_DEPTH = 2


def describe_system(comparison, listed):
    """Returns what the model needs to tell which changes of the inputs matter to this system."""
    packages = [
        f"{name}: {', '.join(old) or 'none'} → {', '.join(new) or 'none'}"
        for name, (old, new) in compare_closures(*comparison.closures).items()
        if name not in listed
    ]
    modules = {".".join(name.split(".")[:MODULE_DEPTH]) for name in comparison.new["options"]}
    return {"name": comparison.name, "packages": packages, "modules": sorted(modules)}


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
    """Returns what a model says about the updates in the report, as lines by `Update`."""
    packages = [entry for comparison in report.comparable for entry in comparison.packages.entries]
    # Configurations can share an update, which needs only one summary.
    changelogs = {
        entry.update: url
        for entry in packages
        for label, url in entry.links
        if entry.update and label == "changelog" and url.startswith("https://")
    }
    repositories = {entry.update: entry.url for entry in report.inputs.entries if entry.update}
    if not changelogs and not repositories:
        return {}

    # The report shows these on their own.
    listed = {entry.name for entry in packages}
    answer = ask(
        {
            "packages": [{**update._asdict(), "changelog": url} for update, url in changelogs.items()],
            "inputs": {
                "updates": [{**update._asdict(), "repository": url} for update, url in repositories.items()],
                "systems": [describe_system(comparison, listed) for comparison in report.comparable if repositories],
                "listed": sorted(listed),
            },
        }
    )
    if answer is None:
        return {}

    summaries = zip([*changelogs, *repositories], answer["packages"] + answer["inputs"], strict=True)
    return {update: [printable(line) for line in lines] for update, lines in summaries}
