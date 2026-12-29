"""Stands in for the program that asks omp's model, which needs a login and answers differently every time."""

import json
import sys
from pathlib import Path

summaries = json.loads(Path(__file__).with_name("summaries.json").read_text())
request = json.load(sys.stdin)


def summarize(kind, updates):
    return [summaries[kind].get(update["name"], []) for update in updates]


print(
    json.dumps(
        {
            "packages": summarize("packages", request["packages"]),
            "inputs": summarize("inputs", request["inputs"]),
            "configurations": [
                summaries["overview"] for _ in request["configurations"]
            ],
        }
    )
)
