import json
import os

import pytest

from whatsnew import cli

FAKE_OMP = """\
#!/bin/sh
case "$1" in
  models) cat "$OMP_ANSWERS/models" ;;
  read) printf '%s\\n' "$2" >> "$OMP_ANSWERS/reads"; cat "$OMP_ANSWERS/page" ;;
  *) printf '%s\\n' "$@" > "$OMP_ANSWERS/arguments"; cat > "$OMP_ANSWERS/prompt"; cat "$OMP_ANSWERS/summary" ;;
esac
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


@pytest.fixture
def without_omp(monkeypatch):
    monkeypatch.setattr("shutil.which", lambda _: None)


@pytest.fixture
def omp(tmp_path, monkeypatch):
    """Puts a fake omp on PATH that answers with the files in the returned directory."""
    binary = tmp_path / "bin" / "omp"
    binary.parent.mkdir()
    binary.write_text(FAKE_OMP)
    binary.chmod(0o755)

    answers = tmp_path / "answers"
    answers.mkdir()
    (answers / "models").write_text('{"models": [{"id": "any"}]}')

    monkeypatch.setenv("PATH", f"{binary.parent}:{os.environ['PATH']}")
    monkeypatch.setenv("OMP_ANSWERS", str(answers))
    return answers
