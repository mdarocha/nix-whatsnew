import sys

from rich.console import Console
from rich.style import Style
from rich.text import Text

from whatsnew.entries import format_summary

PIPED_WIDTH = 120
MAX_DETAIL_WIDTH = 28
LINE_INDENT = " " * 6
SUMMARY_BAR = "│ "
BULLET = "• "
LABEL_STYLES = {"action": "bold red", "security": "bold red", "breaking": "bold yellow"}

console = Console(highlight=False, width=None if sys.stdout.isatty() else PIPED_WIDTH)


def print_title(title, count):
    console.print(Text.assemble("\n", (title, "bold cyan"), (f" ({count})", "dim")))


def print_summary(summary):
    text = Text.assemble(
        *format_summary(summary, str, lambda code: f"`{code}`", lambda label: (f"{label}:", LABEL_STYLES[summary.kind]))
    )
    width = console.width - len(LINE_INDENT + SUMMARY_BAR + BULLET)
    for index, line in enumerate(text.wrap(console, width)):
        prefix = " " * len(BULLET) if index else BULLET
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


def print_report(report):
    console.print("\n📋 [bold]What's new[/bold]")

    for part in report.outline(console.width - len(LINE_INDENT)):
        if part.name:
            console.print(Text.assemble("\n", (part.name, "bold magenta")))
        if part.message:
            console.print(f"  {part.message}")
        for summary in part.overview:
            print_summary(summary)
        for section in part.sections:
            print_section(section)
