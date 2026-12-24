import re
from urllib.parse import quote

from whatsnew.compare import compare

WIDTH = 120
URL_CHARACTERS = ":/?#@!$&'*+,;=%~"

SPECIAL = re.compile(r"([\\`*_{}\[\]<>#|~])")
BACKTICKS = re.compile(r"`+")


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


def render_entry(entry):
    name = link(escape(entry.name), entry.url) if entry.url else code(entry.name)
    line = f"- {entry.kind.emoji} {name}"
    if entry.more:
        line += f" and {entry.more} more"
    if entry.detail:
        line += f" {code(entry.detail.plain)}"
    line += "".join(f" · {link(label, url)}" for label, url in entry.links)
    if entry.description:
        line += f" · {escape(entry.description)}"
    if not entry.lines:
        return line

    diff = "\n".join(text.plain for text in entry.lines)
    marks = fence(diff, 3)
    return "\n  ".join([line, f"{marks}diff", *diff.splitlines(), marks])


def render_section(section):
    entries = "\n".join(map(render_entry, section.entries))
    return f"<details>\n<summary><b>{section.title}</b> ({section.count})</summary>\n\n{entries}\n\n</details>"


def render_highlights(highlights):
    lines = ["**Highlights**\n"]
    for update, summary in highlights:
        lines.append(f"- **{link(escape(update.name), update.changelog)}** {code(f'{update.old} → {update.new}')}")
        lines += [f"  - {escape(line)}" for line in summary]
    return "\n".join(lines)


def render_comparison(comparison, highlights):
    parts = [f"### {escape(comparison.name)}"] if comparison.name else []
    if comparison.problem:
        return "\n\n".join([*parts, comparison.problem])

    if highlights:
        parts.append(render_highlights(highlights))
    return "\n\n".join(parts + [render_section(section) for section in compare(comparison, WIDTH)])


def render(comparisons):
    """Renders pairs of a comparison and its highlights."""
    return "\n\n".join(["## 📋 What's new", *(render_comparison(*pair) for pair in comparisons)]) + "\n"
