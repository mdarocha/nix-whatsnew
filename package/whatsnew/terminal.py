import sys

from rich.console import Console
from rich.style import Style
from rich.text import Text

from whatsnew.compare import compare
from whatsnew.report import SUMMARY_NOTE

PIPED_WIDTH = 120
MAX_DETAIL_WIDTH = 28
LINE_INDENT = " " * 6
SUMMARY_BAR = "│ "

console = Console(highlight=False, width=None if sys.stdout.isatty() else PIPED_WIDTH)


def print_title(title, count):
    console.print(Text.assemble("\n", (title, "bold cyan"), (f" ({count})", "dim")))


def print_summary(text, bullet="• "):
    width = console.width - len(LINE_INDENT + SUMMARY_BAR + bullet)
    for index, line in enumerate(Text(text).wrap(console, width)):
        prefix = " " * len(bullet) if index else bullet
        console.print(Text.assemble(LINE_INDENT, (SUMMARY_BAR, "magenta"), prefix, line))


def print_section(section):
    print_title(section.title, section.count)
    name_width = max(len(entry.name) for entry in section.entries) if section.aligned else 0
    detail_width = min(max(entry.detail.cell_len for entry in section.entries), MAX_DETAIL_WIDTH)

    for entry in section.entries:
        line = Text.assemble("  ", entry.title())
        line.append(" " * (max(name_width - len(entry.name), 0) + 2))
        line.append_text(entry.detail)

        # Hyperlinks are lost outside a terminal, so spell the addresses out there.
        if entry.links and console.is_terminal:
            line.append(" " * (max(detail_width - entry.detail.cell_len, 0) + 2))
            for index, (label, address) in enumerate(entry.links):
                line.append(" · " if index else "", "dim")
                line.append(label, Style(color="blue", underline=True, link=address))
        if entry.description:
            line.append(f"  {entry.description}", "dim")
        if not console.is_terminal:
            for label, address in entry.links:
                line.append(f"\n{LINE_INDENT}{label}: {address}")

        console.print(line, soft_wrap=True)
        for detail in entry.lines:
            console.print(Text.assemble(LINE_INDENT, detail), soft_wrap=True)
        for summary in entry.summary:
            print_summary(summary)


def print_comparison(comparison):
    if comparison.name:
        console.print(Text.assemble("\n", (comparison.name, "bold magenta")))
    if comparison.problem:
        console.print(f"  {comparison.problem}")
        return

    for section in compare(comparison, console.width - len(LINE_INDENT)):
        print_section(section)


def print_header(has_summaries):
    console.print("\n📋 [bold]What's new[/bold]")
    if has_summaries:
        print_summary(SUMMARY_NOTE, bullet="")
