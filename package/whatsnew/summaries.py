import json
import os
import subprocess
from dataclasses import asdict, dataclass

SUMMARIZER = "WHATSNEW_SUMMARIZER"
TIMEOUT_SECONDS = 300


@dataclass(frozen=True)
class Update:
    name: str
    old: str
    new: str
    changelog: str


def find_updates(comparison):
    """Returns the updated packages that have a changelog."""
    if comparison.problem:
        return []

    old, new = comparison.old["packages"], comparison.new["packages"]
    return [
        Update(name, old[name]["version"], new[name]["version"], new[name]["changelog"])
        for name in sorted(old.keys() & new.keys(), key=str.casefold)
        if old[name]["version"] != new[name]["version"] and (new[name]["changelog"] or "").startswith("https://")
    ]


def printable(line):
    # The text comes from a model that read a web page, so keep terminal escapes out.
    return "".join(character for character in line if character.isprintable())


def summarize(updates):
    """Returns the lines about every update that could be summarized, or None when omp isn't set up."""
    try:
        result = subprocess.run(
            [os.environ[SUMMARIZER]],
            input=json.dumps([asdict(update) for update in updates]),
            stdout=subprocess.PIPE,
            text=True,
            timeout=TIMEOUT_SECONDS,
        )
    except subprocess.TimeoutExpired:
        return {}
    if result.returncode != 0:
        return {}

    summaries = json.loads(result.stdout)
    if summaries is None:
        return None
    return {
        update: [printable(line) for line in lines] for update, lines in zip(updates, summaries, strict=True) if lines
    }
