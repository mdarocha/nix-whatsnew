import re
import subprocess

import pytest

from whatsnew import cli
from whatsnew.flake import at_revision


@pytest.fixture
def repository(tmp_path):
    def git(*arguments):
        identity = ("-c", "user.name=cat", "-c", "user.email=cat@example.org")
        subprocess.run(["git", *identity, *arguments], cwd=tmp_path, check=True)

    git("init", "--quiet")
    (tmp_path / "home").mkdir()
    (tmp_path / "home" / "flake.nix").write_text("{ outputs = _: { }; }")
    git("add", "--all")
    git("commit", "--quiet", "--message=Purr")
    return tmp_path


def test_missing_base_revision_is_explained(repository, monkeypatch):
    monkeypatch.setattr("sys.argv", ["whatsnew", "--flake", str(repository), "--base", "HEAD^1"])
    with pytest.raises(SystemExit, match=r"HEAD\^1 is not in the checkout.*fetch-depth"):
        cli.main()


def test_flake_in_a_subdirectory(repository):
    reference = at_revision(repository / "home", "HEAD")
    assert re.fullmatch(rf"git\+file://{repository}\?rev=[0-9a-f]{{40}}&dir=home", reference)
