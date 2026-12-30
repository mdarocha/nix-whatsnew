import json
import os

import pytest
from conftest import make_input, make_package

from whatsnew.report import Comparison, Report
from whatsnew.summaries import MAX_VALUE_LENGTH, request_summaries

CHANGELOG = "https://example.org/changelog"
OLD_REV, NEW_REV = "a" * 40, "b" * 40


def packages(version, changelog=CHANGELOG):
    return {"packages": {"cat": make_package(version, changelog=changelog)}}


def line(text, kind="change", systems=()):
    return {"text": text, "kind": kind, "systems": list(systems)}


def about_packages(*summaries):
    return {"packages": list(summaries), "inputs": [], "configurations": []}


def inputs(rev):
    return {"inputs": {"cats": make_input(rev)}, "options": {"cat.food.bowls": [1], "cat.food.kind": ["fish" * 50]}}


@pytest.fixture
def closures(tmp_path, monkeypatch):
    """Writes a list of store paths for each generation, and returns the flags that pass on the old one."""

    def write(old, new):
        for name, paths in (("old", old), ("new", new)):
            listing = tmp_path / f"{name}.closure"
            listing.write_text("".join(f"/nix/store/{'0' * 32}-{path}\n" for path in paths))
        nix_store = tmp_path / "bin" / "nix-store"
        nix_store.parent.mkdir()
        graph = tmp_path / "new.graph"
        graph.write_text("".join(f'"{"0" * 32}-{path}" -> "{"1" * 32}-toy-1.0" [color = "red"];\n' for path in new))
        nix_store.write_text(
            f'#!/bin/sh\ncase "$2" in --graph) cat "{graph}" ;; *) cat "{tmp_path}/new.closure" ;; esac\n'
        )
        nix_store.chmod(0o755)
        monkeypatch.setenv("PATH", str(nix_store.parent), prepend=os.pathsep)
        return ["--old-closure", str(tmp_path / "old.closure")]

    return write


def test_summary_is_under_its_update(whatsnew, summarizer):
    summarizer.answer(about_packages([line("Purrs now."), line("Eats `fish` only.", "breaking")]))
    new = make_package("2.0", changelog=CHANGELOG, homepage="http://example.org", modules=["services.cat"])

    output = whatsnew(packages("1.0"), {"packages": {"cat": new, "dog": make_package("1.0")}, "modules": ["a"]})

    assert output.index("cat  1.0 → 2.0") < output.index("│ • Purrs now.") < output.index("+ dog")
    assert "│ • Breaking: Eats `fish` only.\n" in output
    assert summarizer.request == {
        "packages": [
            {
                "name": "cat",
                "old": "1.0",
                "new": "2.0",
                "description": None,
                "changelog": CHANGELOG,
                "homepage": None,
                "repository": None,
                "revisions": [None, None],
                "systems": [{"name": None, "modules": ["services.cat"]}],
            }
        ],
        "inputs": [],
        "configurations": [],
        "systems": [
            {
                "name": None,
                "modules": ["a"],
                "options": {},
                "moduleFiles": [],
                "machine": None,
                "closure": {},
                "installed": {},
                "dependencies": {},
            },
        ],
    }


def test_input_is_summarized_from_what_changed_in_the_system(whatsnew, summarizer, closures):
    flags = closures(["glibc-2.44-57", "glibc-2.44-57-bin", "nap-1", "toy-0.9"], ["glibc-2.44-79", "nap-2", "purr-1.0"])
    summarizer.answer({"packages": [], "inputs": [[line("glibc 2.44-79.")]], "configurations": []})

    output = whatsnew(inputs(OLD_REV), inputs(NEW_REV), *flags)

    assert output.index("~ cats") < output.index("│ • glibc 2.44-79.")
    assert summarizer.request["inputs"] == [
        {"name": "cats", "repository": "https://github.com/octo/cat", "old": OLD_REV, "new": NEW_REV}
    ]
    [system] = summarizer.request["systems"]
    assert system["closure"] == {
        "glibc": [["2.44-57"], ["2.44-79"]],
        "nap": [["1"], ["2"]],
        "purr": [[], ["1.0"]],
        "toy": [["0.9"], []],
    }
    assert system["installed"] == {"glibc": {"2.44-79": ["toy"]}, "nap": {"2": ["toy"]}, "purr": {"1.0": ["toy"]}}
    assert system["dependencies"] == {"toy": ["glibc", "nap", "purr"]}
    assert system["options"]["cat.food.bowls"] == "1"
    assert len(system["options"]["cat.food.kind"]) == MAX_VALUE_LENGTH


def test_older_manifests_do_not_say_what_runs_a_package(whatsnew, summarizer):
    summarizer.answer(about_packages([]))
    whatsnew(packages("1.0"), packages("2.0"))
    assert summarizer.request["systems"][0]["modules"] is None
    assert summarizer.request["packages"][0]["systems"] == [{"name": None, "modules": None}]


def test_input_is_summarized_without_the_closures(whatsnew, summarizer):
    summarizer.answer({"packages": [], "inputs": [[line("New toys.")]], "configurations": []})
    assert "│ • New toys." in whatsnew(inputs(OLD_REV), inputs(NEW_REV))
    assert summarizer.request["systems"][0]["closure"] == {}


def test_line_names_the_systems_it_is_about(summarizer):
    versions = [
        json.loads(json.dumps({"inputs": {}, "options": {}, **packages(version)})) for version in ("1.0", "2.0")
    ]
    report = Report([Comparison(*versions, name) for name in ("home", "work")])
    about = (["home"], ["home", "work"], ["elsewhere"])
    summarizer.answer(about_packages([line("Purrs.", systems=systems) for systems in about]))

    [lines] = request_summaries(report)[0].values()

    assert [summary.systems for summary in lines] == [["home"], [], []]
    assert len(summarizer.request["packages"]) == 1


def test_escape_sequences_are_dropped(whatsnew, summarizer):
    summarizer.answer(about_packages([line("\x1b]0;evil\x07fine")]))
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


def test_summaries_can_be_turned_off(whatsnew, summarizer):
    assert "Packages (1)" in whatsnew(packages("1.0"), packages("2.0"), "--no-summary")
    assert summarizer.request is None


def test_changed_options_alone_need_no_summary(whatsnew, summarizer):
    assert "Options (1)" in whatsnew({}, {"options": {"cat.sound": ["purr"]}})
    assert summarizer.request is None
