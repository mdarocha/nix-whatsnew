import os

import pytest
from conftest import make_input, make_package

CHANGELOG = "https://example.org/changelog"
OLD_REV, NEW_REV = "a" * 40, "b" * 40


def packages(version, changelog=CHANGELOG):
    return {"packages": {"cat": make_package(version, changelog=changelog)}}


def about_packages(*summaries):
    return {"packages": list(summaries), "inputs": []}


def inputs(rev):
    return {"inputs": {"cats": make_input(rev)}, "options": {"cat.food.bowls": [1], "cat.food.kind": ["fish"]}}


@pytest.fixture
def closures(tmp_path, monkeypatch):
    """Writes a list of store paths for each generation, and returns the flags that pass on the old one."""

    def write(old, new):
        for name, paths in (("old", old), ("new", new)):
            listing = tmp_path / f"{name}.closure"
            listing.write_text("".join(f"/nix/store/{'0' * 32}-{path}\n" for path in paths))
        nix_store = tmp_path / "bin" / "nix-store"
        nix_store.parent.mkdir()
        nix_store.write_text(f'#!/bin/sh\ncat "{tmp_path}/new.closure"\n')
        nix_store.chmod(0o755)
        monkeypatch.setenv("PATH", str(nix_store.parent), prepend=os.pathsep)
        return ["--old-closure", str(tmp_path / "old.closure")]

    return write


def test_summary_is_under_its_update(whatsnew, summarizer):
    summarizer.answer(about_packages(["Purrs now."]))
    dog = {"dog": make_package("1.0")}

    output = whatsnew(packages("1.0"), {"packages": {**packages("2.0")["packages"], **dog}})

    assert output.index("cat  1.0 → 2.0") < output.index("│ • Purrs now.") < output.index("+ dog")
    assert summarizer.request == {
        "packages": [{"name": "cat", "old": "1.0", "new": "2.0", "changelog": CHANGELOG}],
        "inputs": {"updates": [], "systems": [], "listed": ["cat", "dog"]},
    }


def test_input_is_summarized_from_what_changed_in_the_system(whatsnew, summarizer, closures):
    flags = closures(["glibc-2.44-57", "glibc-2.44-57-bin", "nap-1"], ["glibc-2.44-79", "nap-2", "purr-1.0"])
    summarizer.answer({"packages": [], "inputs": [["glibc 2.44-79."]]})
    nap = ({"packages": {"nap": make_package(version)}} for version in ("1", "2"))

    output = whatsnew(inputs(OLD_REV) | next(nap), inputs(NEW_REV) | next(nap), *flags)

    assert output.index("~ cats") < output.index("│ • glibc 2.44-79.")
    assert summarizer.request["inputs"] == {
        "updates": [{"name": "cats", "repository": "https://github.com/octo/cat", "old": OLD_REV, "new": NEW_REV}],
        "systems": [
            {"name": None, "packages": ["glibc: 2.44-57 → 2.44-79", "purr: none → 1.0"], "modules": ["cat.food"]}
        ],
        "listed": ["nap"],
    }


def test_input_is_summarized_without_the_closures(whatsnew, summarizer):
    summarizer.answer({"packages": [], "inputs": [["New toys."]]})
    assert "│ • New toys." in whatsnew(inputs(OLD_REV), inputs(NEW_REV))
    assert summarizer.request["inputs"]["systems"][0]["packages"] == []


def test_escape_sequences_are_dropped(whatsnew, summarizer):
    summarizer.answer(about_packages(["\x1b]0;evil\x07fine"]))
    output = whatsnew(packages("1.0"), packages("2.0"))
    assert "\x1b" not in output
    assert "fine" in output


@pytest.mark.parametrize("script", ["#!/bin/sh\nexit 1\n", "#!/bin/sh\necho oops\n", "#!/nowhere\n"])
def test_failure_does_not_lose_the_report(whatsnew, summarizer, script):
    summarizer.path.write_text(script)
    output = whatsnew(packages("1.0"), packages("2.0"))
    assert "The updates could not be summarized." in output
    assert "cat  1.0 → 2.0" in output


def test_nothing_is_said_without_a_model(whatsnew):
    output = whatsnew(packages("1.0"), packages("2.0"))
    assert "│" not in output
    assert "summarized" not in output


@pytest.mark.parametrize(("flags", "changelog"), [(["--no-summary"], CHANGELOG), ([], None)])
def test_summaries_are_skipped(whatsnew, summarizer, flags, changelog):
    output = whatsnew(packages("1.0", changelog), packages("2.0", changelog), *flags)
    assert "Packages (1)" in output
    assert summarizer.request is None
