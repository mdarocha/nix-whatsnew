"""Draws colored terminal output, read from standard input, as an SVG image."""

import os
import sys

from rich.console import Console
from rich.text import Text

output = Text.from_ansi(sys.stdin.read().strip("\n"))
width = max(line.cell_len for line in output.split()) + 1

with open(os.devnull, "w") as discarded:
    console = Console(record=True, width=width, file=discarded)
    # The blank line keeps the image from cutting off the last one.
    console.print(output, end="\n\n")
    console.save_svg(sys.argv[1], title="")
