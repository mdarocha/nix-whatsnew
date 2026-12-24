import pytest
from conftest import make_package

CHANGELOG = "https://example.org/changelog"


def packages(version, changelog=CHANGELOG):
    return {"packages": {"cat": make_package(version, changelog=changelog)}}


def test_summary_is_printed_after_the_changes(whatsnew, summarizer):
    summarizer.answer([["Purrs now."]])

    output = whatsnew(packages("1.0"), packages("2.0"))

    assert output.index("Packages (1)") < output.index("Highlights (1)") < output.index("Purrs now.")
    assert summarizer.updates == [{"name": "cat", "old": "1.0", "new": "2.0", "changelog": CHANGELOG}]


def test_escape_sequences_are_dropped(whatsnew, summarizer):
    summarizer.answer([["\x1b]0;evil\x07fine"]])
    output = whatsnew(packages("1.0"), packages("2.0"))
    assert "\x1b" not in output
    assert "fine" in output


def test_failure_is_reported(whatsnew, summarizer):
    summarizer.path.write_text("#!/bin/sh\nexit 1\n")
    assert "The updates could not be summarized." in whatsnew(packages("1.0"), packages("2.0"))


def test_nothing_is_said_without_a_model(whatsnew):
    output = whatsnew(packages("1.0"), packages("2.0"))
    assert "Highlights" not in output
    assert "summarized" not in output


@pytest.mark.parametrize(("flags", "changelog"), [(["--no-summary"], CHANGELOG), ([], None)])
def test_summaries_are_skipped(whatsnew, summarizer, flags, changelog):
    output = whatsnew(packages("1.0", changelog), packages("2.0", changelog), *flags)
    assert "Packages (1)" in output
    assert summarizer.updates is None
