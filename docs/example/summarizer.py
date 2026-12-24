"""Stands in for the program that asks omp's model, which needs a login and answers differently every time."""

import json
import sys
from pathlib import Path

summaries = json.loads(Path(__file__).with_name("summaries.json").read_text())
print(
    json.dumps([summaries.get(update["name"], []) for update in json.load(sys.stdin)])
)
