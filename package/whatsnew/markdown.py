import re
from collections import defaultdict
from os.path import commonprefix
from urllib.parse import quote

from whatsnew.entries import count, format_summary

WIDTH = 120
URL_CHARACTERS = ":/?#@!$&'*+,;=%~"
MAX_GROUP_SIZE = 15

# GitHub's boxes, most urgent first. Lines of another kind only get a quote.
ALERTS = {"WARNING": {"action", "breaking"}, "IMPORTANT": {"security"}}

SPECIAL = re.compile(r"([\\`*_{}\[\]<>|~])")
REFERENCE = re.compile(r"([@#])")
BACKTICKS = re.compile(r"`+")
BAR = re.compile(r"(?<!\\)\|")

# Quoted parts of an option name can contain dots.
NAME_PART = re.compile(r'(?:"(?:\\.|[^"\\])*"|[^."])+')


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


def render_name(entry, prefix=""):
    name = link(escape(entry.name), entry.url) if entry.url else code(entry.name.removeprefix(prefix))
    return f"{name} and {entry.more} more" if entry.more else name


def render_details(entry):
    # The name already links to its own address.
    details = [link(label, url) for label, url in entry.links if url != entry.url]
    if entry.description:
        details.append(escape(entry.description))
    return " · ".join(details)


def render_summary(lines, default_alert=None):
    """Renders a box in the color of the most urgent line."""
    kinds = {line.kind for line in lines}
    alert = next((alert for alert, urgent in ALERTS.items() if kinds & urgent), default_alert)
    items = [f"- {''.join(format_summary(line, escape, code, lambda label: f'**{label}:**'))}" for line in lines]
    return "\n".join(f"> {line}" for line in ([f"[!{alert}]"] if alert else []) + items)


def render_summarized(entry):
    title = f"{entry.kind.emoji} **{render_name(entry)}** {code(entry.detail.plain)}"
    if details := render_details(entry):
        title += f" · {details}"

    return f"{title}\n\n{render_summary(entry.summary)}"


def cell(text):
    # A bar ends the cell, even in code.
    return BAR.sub(r"\|", text)


def format_table(header, rows):
    return "\n".join(f"| {' | '.join(row)} |" for row in [header, ("-",) * len(header), *rows])


def render_table(entries):
    rows = [
        (entry.kind.emoji, cell(render_name(entry)), cell(code(entry.detail.plain)), render_details(entry))
        for entry in entries
    ]
    return format_table(("", "Name", "Version", "Details"), rows)


def group_options(entries):
    """Splits options into groups of a readable size. Returns the shared start of the names with each group."""
    if len(entries) == 1:
        return [("", entries)]

    paths = [NAME_PART.findall(entry.name) for entry in entries]
    shared = commonprefix([path[:-1] for path in paths])
    children = defaultdict(list)
    for path, entry in zip(paths, entries, strict=True):
        children[path[len(shared)]].append(entry)

    prefix = "".join(f"{part}." for part in shared)
    # An option and those below it can end up as the only child, which can't be split.
    if len(entries) <= MAX_GROUP_SIZE or len(children) == 1:
        return [(prefix, entries)]

    single = [child[0] for child in children.values() if len(child) == 1]
    groups = [(prefix, single)] if single else []
    for child in children.values():
        if len(child) > 1:
            groups += group_options(child)
    return groups


def render_diff(entry):
    diff = "\n".join(text.plain for text in entry.lines)
    marks = fence(diff, 3)
    return "\n  ".join([f"- {entry.kind.emoji} {render_name(entry)}", f"{marks}diff", *diff.splitlines(), marks])


def render_option_table(entries):
    rows = []
    for prefix, group in group_options(entries):
        if prefix:
            rows.append(("", f"**{cell(code(prefix.removesuffix('.')))}**", ""))
        for entry in group:
            value = cell(code(entry.detail.plain)) if entry.detail else ""
            rows.append((entry.kind.emoji, cell(render_name(entry, prefix)), value))
    return format_table(("", "Option", "Value"), rows)


def render_options(entries):
    # A long line of a diff would make the whole table scroll sideways.
    diffs = [entry for entry in entries if entry.lines]
    short = [entry for entry in entries if not entry.lines]
    blocks = ["\n".join(map(render_diff, diffs))] if diffs else []
    if short:
        blocks.append(render_option_table(short))
    return "\n\n".join(blocks)


def fold(title, content):
    return f"<details>\n<summary>{title}</summary>\n\n{content}\n\n</details>"


def render_section(section):
    rest = section.rest
    entries = render_table(rest) if section.aligned else render_options(rest)
    if not section.summarized:
        return fold(f"<b>{section.title}</b> ({section.count})", entries)

    parts = [f"### {section.title} ({section.count})", *map(render_summarized, section.summarized)]
    if rest:
        parts.append(fold(f"{count(rest)} more", entries))
    return "\n\n".join(parts)


def render_part(part):
    blocks = [f"## 📋 What changes on {escape(part.name)}" if part.name else "## 📋 What changes"]
    if part.message:
        blocks.append(part.message)
    if part.overview:
        blocks.append(render_summary(part.overview, default_alert="NOTE"))
    return "\n\n".join(blocks + [render_section(section) for section in part.sections]) + "\n"


def render_configurations(report):
    """Returns a page for every configuration that changed, by name."""
    return {part.name: render_part(part) for part in report.changed_configurations(WIDTH)}
