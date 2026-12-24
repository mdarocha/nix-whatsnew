import re
from dataclasses import dataclass, field
from os.path import commonprefix
from pathlib import Path
from typing import NamedTuple

from rich.style import Style
from rich.text import Text


class Kind(NamedTuple):
    marker: str
    color: str
    emoji: str


ADDED = Kind("+", "green", "🟢")
REMOVED = Kind("-", "red", "🔴")
CHANGED = Kind("~", "yellow", "🟡")

# Shown in the style of the summaries.
SUMMARY_NOTE = "Text in this style is written by an AI model from changelogs and version changes. It can be wrong."
CODE_SPAN = re.compile(r"`([^`]+)`")


@dataclass
class Entry:
    kind: Kind
    name: str
    detail: Text = field(default_factory=Text)
    links: list = field(default_factory=list)
    url: str | None = None
    description: str | None = None
    # How many other options changed in the same way.
    more: int = 0
    lines: list = field(default_factory=list)
    # What a model says about the change.
    summary: list = field(default_factory=list)

    def title(self):
        title = Text.assemble(
            (self.kind.marker, f"bold {self.kind.color}"), " ", (self.name, Style(bold=True, link=self.url))
        )
        if self.more:
            title.append(f" and {self.more} more", "dim")
        return title


def format_summary(line, format_text, format_code):
    """Formats a line in which the model marks code with backticks."""
    parts = CODE_SPAN.split(line)
    return "".join(format_code(part) if index % 2 else format_text(part) for index, part in enumerate(parts))


def count(entries):
    return sum(1 + entry.more for entry in entries)


@dataclass
class Section:
    title: str
    entries: list
    # Whether the entries line up in columns.
    aligned: bool = True

    @property
    def count(self):
        return count(self.entries)

    @property
    def summarized(self):
        return [entry for entry in self.entries if entry.summary]

    @property
    def rest(self):
        return [entry for entry in self.entries if not entry.summary]


@dataclass
class Comparison:
    """The manifests of one configuration, None where it has none."""

    old: dict | None
    new: dict | None
    name: str | None = None
    # What to read the old and new store paths from, see `list_closure`.
    closures: tuple[Path | None, Path | None] = (None, None)
    # Lines by the name of the package.
    package_summaries: dict = field(default_factory=dict)

    @property
    def problem(self):
        """Says why the manifests can't be compared, or returns None."""
        if self.old and self.new:
            return None
        side = "new" if self.old else "old"
        return f"The {side} generation was built without whatsnew, so there is nothing to compare."


@dataclass
class Report:
    comparisons: list
    # Lines by the name of the input.
    input_summaries: dict = field(default_factory=dict)

    @property
    def comparable(self):
        return [comparison for comparison in self.comparisons if not comparison.problem]

    @property
    def inputs(self):
        """The old and new flake inputs, which configurations of one flake share."""
        for comparison in self.comparable:
            return comparison.old["inputs"], comparison.new["inputs"]
        return {}, {}

    @property
    def has_summaries(self):
        return bool(self.input_summaries) or any(comparison.package_summaries for comparison in self.comparisons)


def change_kind(old, new):
    if old is None:
        return ADDED
    return REMOVED if new is None else CHANGED


def transition(old, new):
    """Highlights the part of `new` that differs, starting at a component boundary."""
    shared = re.match(r"(.*[.\-])?", commonprefix([old, new])).end()
    return Text.assemble((old, "dim"), (" → ", "dim"), new[:shared], (new[shared:], "bold green"))
