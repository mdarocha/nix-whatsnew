import re
from dataclasses import dataclass, field
from os.path import commonprefix
from typing import NamedTuple

from rich.style import Style
from rich.text import Text


class Kind(NamedTuple):
    marker: str
    color: str
    emoji: str


ADDED = Kind("+", "green", "➕")
REMOVED = Kind("-", "red", "➖")
CHANGED = Kind("~", "yellow", "〰️")

CODE_SPAN = re.compile(r"`([^`]+)`")


class Update(NamedTuple):
    """Identifies an update, which several configurations can share."""

    name: str
    old: str
    new: str


class SummaryLine(NamedTuple):
    """What a model says about an update."""

    text: str
    kind: str = "change"
    # The configurations it is about, empty for all of them.
    systems: list = []


LABELS = {"action": "Action needed", "security": "Security", "breaking": "Breaking"}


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
    update: Update | None = None
    # Holds `SummaryLine`s.
    summary: list = field(default_factory=list)

    def title(self):
        title = Text.assemble(
            (self.kind.marker, f"bold {self.kind.color}"), " ", (self.name, Style(bold=True, link=self.url))
        )
        if self.more:
            title.append(f" and {self.more} more", "dim")
        return title


def format_summary(line, format_text, format_code, format_label):
    """Formats a line in which the model marks code with backticks. Returns its parts."""
    parts = [
        format_code(part) if index % 2 else format_text(part) for index, part in enumerate(CODE_SPAN.split(line.text))
    ]
    if line.kind in LABELS:
        parts[:0] = [format_label(LABELS[line.kind]), " "]
    if line.systems:
        parts.append(format_text(f" ({', '.join(line.systems)})"))
    return parts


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


def change_kind(old, new):
    if old is None:
        return ADDED
    return REMOVED if new is None else CHANGED


def transition(old, new):
    """Highlights the part of `new` that differs, starting at a component boundary."""
    shared = re.match(r"(.*[.\-])?", commonprefix([old, new])).end()
    return Text.assemble((old, "dim"), (" → ", "dim"), new[:shared], (new[shared:], "bold green"))
