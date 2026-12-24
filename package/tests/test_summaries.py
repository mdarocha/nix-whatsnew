import json

import pytest
from conftest import make_package

from whatsnew.summaries import MAX_EXCERPT_LENGTH, changelog_excerpt

CHANGELOG = "https://example.org/changelog"


def packages(version, changelog=CHANGELOG):
    return {"packages": {"cat": make_package(version, changelog=changelog)}}


def test_summary_is_printed_after_the_changes(whatsnew, omp):
    (omp / "page").write_text("# 2.0\nNew purr.\n# 1.0\nFirst.")
    (omp / "summary").write_text('{"packages": [{"name": "cat", "lines": ["Purrs now."]}]}')

    output = whatsnew(packages("1.0"), packages("2.0"))

    assert output.index("Packages (1)") < output.index("Highlights (1)") < output.index("Purrs now.")
    assert json.loads((omp / "prompt").read_text()) == [
        {"name": "cat", "old": "1.0", "new": "2.0", "changelog": "# 2.0\nNew purr.\n"}
    ]


def test_model_gets_no_tools(whatsnew, omp):
    (omp / "page").write_text("# 2.0")
    (omp / "summary").write_text('{"packages": []}')
    whatsnew(packages("1.0"), packages("2.0"))
    assert "--no-tools" in (omp / "arguments").read_text().splitlines()


def test_escape_sequences_are_dropped(whatsnew, omp):
    (omp / "page").write_text("# 2.0")
    summary = {"packages": [{"name": "cat", "lines": ["\x1b]0;evil\x07fine"]}]}
    (omp / "summary").write_text(json.dumps(summary))
    output = whatsnew(packages("1.0"), packages("2.0"))
    assert "\x1b" not in output
    assert "fine" in output


def test_failed_summary_is_reported(whatsnew, omp):
    (omp / "page").write_text("# 2.0")
    assert "omp could not summarize the updates." in whatsnew(packages("1.0"), packages("2.0"))


@pytest.mark.parametrize(
    ("models", "flags", "changelog"),
    [
        ('{"models": []}', [], CHANGELOG),
        ('{"models": [{}]}', ["--no-summary"], CHANGELOG),
        ('{"models": [{}]}', [], None),
    ],
    ids=["logged out", "disabled", "no changelog"],
)
def test_summaries_are_skipped(whatsnew, omp, models, flags, changelog):
    (omp / "models").write_text(models)
    output = whatsnew(packages("1.0", changelog), packages("2.0", changelog), *flags)
    assert "Packages (1)" in output
    assert "omp" not in output
    assert not (omp / "reads").exists()


def test_excerpt_prefers_headings_to_navigation():
    page = "v2.0\nv1.0\n## v2.0\nNew.\n## v1.0\nOld."
    assert changelog_excerpt(page, "1.0", "2.0") == "## v2.0\nNew.\n"


def test_excerpt_of_page_without_the_version_is_its_start():
    assert changelog_excerpt("x" * (MAX_EXCERPT_LENGTH + 1), "1.0", "2.0") == "x" * MAX_EXCERPT_LENGTH


def test_summary_of_unknown_package_is_ignored(whatsnew, omp):
    (omp / "page").write_text("# 2.0")
    summary = {"packages": [{"name": name, "lines": ["Text."]} for name in ("cat", "dog")]}
    (omp / "summary").write_text(json.dumps(summary))
    output = whatsnew(packages("1.0"), packages("2.0"))
    assert "Highlights (1)" in output
    assert "dog" not in output
