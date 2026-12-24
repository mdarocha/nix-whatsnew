import re
from urllib.parse import quote

from whatsnew.entries import count, format_summary

WIDTH = 120
URL_CHARACTERS = ":/?#@!$&'*+,;=%~"

SPECIAL = re.compile(r"([\\`*_{}\[\]<>|~])")
REFERENCE = re.compile(r"([@#])")
BACKTICKS = re.compile(r"`+")
BAR = re.compile(r"(?<!\\)\|")


def escape(text):
    # The comment keeps GitHub from notifying a person or linking an issue. A backslash doesn't.
    return REFERENCE.sub(r"\1<!-- -->", SPECIAL.sub(r"\\\1", text))


def link(text, url):
    return f"[{text}]({quote(url, safe=URL_CHARACTERS)})" if url else text


def fence(text, shortest):
    longest = max((len(run) for run in BACKTICKS.findall(text)), default=0)
    return "`" * max(shortest, longest + 1)


def code(text):
    marks = fence(text, 1)
    padding = " " if text.startswith("`") or text.endswith("`") else ""
    return f"{marks}{padding}{text}{padding}{marks}"


def render_name(entry):
    name = link(escape(entry.name), entry.url) if entry.url else code(entry.name)
    return f"{name} and {entry.more} more" if entry.more else name


def render_details(entry):
    details = [link(label, url) for label, url in entry.links]
    if entry.description:
        details.append(escape(entry.description))
    return " · ".join(details)


def render_summarized(entry):
    title = f"{entry.kind.emoji} **{render_name(entry)}** {code(entry.detail.plain)}"
    if details := render_details(entry):
        title += f" · {details}"

    summary = "\n".join(f"> - {format_summary(line, escape, code)}" for line in entry.summary)
    return f"{title}\n\n{summary}"


def cell(text):
    # A bar ends the cell, even in code.
    return BAR.sub(r"\|", text)


def render_table(entries):
    rows = [
        (entry.kind.emoji, cell(render_name(entry)), cell(code(entry.detail.plain)), render_details(entry))
        for entry in entries
    ]
    header = [("", "Name", "Version", "Details"), ("-",) * 4]
    return "\n".join(f"| {' | '.join(row)} |" for row in header + rows)


def render_item(entry):
    line = f"- {entry.kind.emoji} {render_name(entry)}"
    if entry.detail:
        line += f" {code(entry.detail.plain)}"
    if not entry.lines:
        return line

    diff = "\n".join(text.plain for text in entry.lines)
    marks = fence(diff, 3)
    return "\n  ".join([line, f"{marks}diff", *diff.splitlines(), marks])


def fold(title, content):
    return f"<details>\n<summary>{title}</summary>\n\n{content}\n\n</details>"


def render_section(section):
    rest = section.rest
    entries = render_table(rest) if section.aligned else "\n".join(map(render_item, rest))
    if not section.summarized:
        return fold(f"<b>{section.title}</b> ({section.count})", entries)

    parts = [f"#### {section.title} ({section.count})", *map(render_summarized, section.summarized)]
    if rest:
        parts.append(fold(f"{count(rest)} more", entries))
    return "\n\n".join(parts)


def render_part(part):
    blocks = [f"### {escape(part.name)}"] if part.name else []
    if part.message:
        blocks.append(part.message)
    return "\n\n".join(blocks + [render_section(section) for section in part.sections])


def render(report):
    return "\n\n".join(["## 📋 What's new", *map(render_part, report.outline(WIDTH))]) + "\n"
