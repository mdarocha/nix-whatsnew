import json

import pytest

from whatsnew import cli
from whatsnew.summaries import SUMMARIZER

FAKE_SUMMARIZER = """\
#!/bin/sh
cat > "$0.updates"
cat "$0.answer"
"""


def make_package(version, **fields):
    empty = dict.fromkeys(("description", "homepage", "changelog", "repository", "rev"))
    return {"version": version, **empty, **fields}


def make_input(rev, **fields):
    source = {"type": "github", "owner": "octo", "repo": "cat", "lastModified": 1797630000, "narHash": "sha256-AAAA"}
    return {**source, "rev": rev, **fields}


@pytest.fixture
def whatsnew(tmp_path, monkeypatch, capsys):
    """Runs the command on two manifests and returns what it printed."""

    def run(old, new, *flags):
        paths = []
        for name, manifest in (("old", old), ("new", new)):
            generation = tmp_path / name
            generation.mkdir(exist_ok=True)
            if manifest is not None:
                complete = {"inputs": {}, "packages": {}, "options": {}, **manifest}
                (generation / "whatsnew.json").write_text(json.dumps(complete))
            paths.append(str(generation))

        monkeypatch.setattr("sys.argv", ["whatsnew", *paths, *flags])
        cli.main()
        return capsys.readouterr().out

    return run


class Summarizer:
    """Stands in for the program that asks omp's model."""

    def __init__(self, path):
        self.path = path
        self.answer(None)

    def answer(self, summaries):
        self.path.with_suffix(".answer").write_text(json.dumps(summaries))

    @property
    def updates(self):
        updates = self.path.with_suffix(".updates")
        return json.loads(updates.read_text()) if updates.exists() else None


@pytest.fixture(autouse=True)
def summarizer(tmp_path, monkeypatch):
    path = tmp_path / "summarizer"
    path.write_text(FAKE_SUMMARIZER)
    path.chmod(0o755)
    monkeypatch.setenv(SUMMARIZER, str(path))
    return Summarizer(path)


@pytest.fixture(autouse=True)
def outside_github(monkeypatch):
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
