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


ADDED = Kind("+", "green", "🟢")
REMOVED = Kind("-", "red", "🔴")
CHANGED = Kind("~", "yellow", "🟡")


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

    def title(self):
        title = Text.assemble(
            (self.kind.marker, f"bold {self.kind.color}"), " ", (self.name, Style(bold=True, link=self.url))
        )
        if self.more:
            title.append(f" and {self.more} more", "dim")
        return title


@dataclass
class Section:
    title: str
    entries: list
    # Whether the entries line up in columns.
    aligned: bool = True

    @property
    def count(self):
        return sum(1 + entry.more for entry in self.entries)


@dataclass
class Comparison:
    """The manifests of one configuration, None where it has none."""

    old: dict | None
    new: dict | None
    name: str | None = None

    @property
    def problem(self):
        """Says why there is nothing to show, or returns None."""
        if not self.old or not self.new:
            side = "new" if self.old else "old"
            return f"The {side} generation was built without whatsnew, so there is nothing to compare."
        return "No changes." if self.old == self.new else None


def change_kind(old, new):
    if old is None:
        return ADDED
    return REMOVED if new is None else CHANGED


def transition(old, new):
    """Highlights the part of `new` that differs, starting at a component boundary."""
    shared = re.match(r"(.*[.\-])?", commonprefix([old, new])).end()
    return Text.assemble((old, "dim"), (" → ", "dim"), new[:shared], (new[shared:], "bold green"))
