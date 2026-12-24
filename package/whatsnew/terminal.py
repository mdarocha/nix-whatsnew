import re
import sys
from os.path import commonprefix

from rich.console import Console
from rich.text import Text

PIPED_WIDTH = 120

ADDED = ("+", "green")
REMOVED = ("-", "red")
CHANGED = ("~", "yellow")

console = Console(highlight=False, width=None if sys.stdout.isatty() else PIPED_WIDTH)


def change_kind(old, new):
    if old is None:
        return ADDED
    return REMOVED if new is None else CHANGED


def print_title(title, count):
    console.print(Text.assemble("\n", (title, "bold cyan"), (f" ({count})", "dim")))


def transition(old, new):
    """Highlights the part of `new` that differs, starting at a component boundary."""
    shared = re.match(r"(.*[.\-])?", commonprefix([old, new])).end()
    return Text.assemble((old, "dim"), (" → ", "dim"), new[:shared], (new[shared:], "bold green"))
