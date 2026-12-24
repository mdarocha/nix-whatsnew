import re
from urllib.parse import quote

from whatsnew.compare import compare
from whatsnew.report import SUMMARY_NOTE, count, format_summary

WIDTH = 120
URL_CHARACTERS = ":/?#@!$&'*+,;=%~"

SPECIAL = re.compile(r"([\\`*_{}\[\]<>#|~])")
BACKTICKS = re.compile(r"`+")
BAR = re.compile(r"(?<!\\)\|")


def escape(text):
    # The comment keeps a name from turning into a mention that notifies someone.
    return SPECIAL.sub(r"\\\1", text).replace("@", "@<!-- -->")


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


def render_comparison(comparison):
    parts = [f"### {escape(comparison.name)}"] if comparison.name else []
    if comparison.problem:
        return "\n\n".join([*parts, comparison.problem])
    return "\n\n".join(parts + [render_section(section) for section in compare(comparison, WIDTH)])


def render(comparisons):
    parts = ["## 📋 What's new"]
    if any(comparison.has_summaries for comparison in comparisons):
        parts.append(f"> {SUMMARY_NOTE}")
    return "\n\n".join([*parts, *map(render_comparison, comparisons)]) + "\n"
