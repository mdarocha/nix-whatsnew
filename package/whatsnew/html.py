"""Renders a report as an unstyled HTML fragment, for embedding in a page."""

from html import escape

from whatsnew.entries import ADDED, CHANGED, REMOVED, count, format_summary

WIDTH = 120
CLASSES = {ADDED: "added", REMOVED: "removed", CHANGED: "changed"}
LINE_CLASSES = {kind.marker: name for kind, name in CLASSES.items()}


def link(text, url):
    # Homepages come from package metadata, so keep other schemes such as javascript: out.
    if not (url or "").startswith(("https://", "http://")):
        return escape(text)
    return f'<a href="{escape(url)}">{escape(text)}</a>'


def render_summary(lines):
    items = (
        f'<li class="{line.kind}">'
        + "".join(
            format_summary(
                line, escape, lambda code: f"<code>{escape(code)}</code>", lambda label: f"<strong>{label}:</strong>"
            )
        )
        + "</li>"
        for line in lines
    )
    return f'<ul class="summary">{"".join(items)}</ul>'


def render_line(line):
    name = LINE_CLASSES.get(line[:1])
    return f'<span class="{name}">{escape(line)}</span>' if name else escape(line)


def render_entry(entry):
    parts = [link(entry.name, entry.url)]
    if entry.more:
        parts.append(f"and {entry.more} more")
    if entry.detail:
        parts.append(f"<code>{escape(entry.detail.plain)}</code>")
    parts += [link(label, url) for label, url in entry.links]
    if entry.description:
        parts.append(escape(entry.description))
    if entry.lines:
        diff = "\n".join(render_line(text.plain) for text in entry.lines)
        parts.append(f"<pre>{diff}</pre>")
    if entry.summary:
        parts.append(render_summary(entry.summary))
    return f'<li class="{CLASSES[entry.kind]}">{" ".join(parts)}</li>'


def render_list(entries):
    return "\n".join(["<ul>", *map(render_entry, entries), "</ul>"])


def fold(title, entries):
    return f"<details>\n<summary>{title}</summary>\n{render_list(entries)}\n</details>"


def render_section(section):
    title = f"{escape(section.title)} ({section.count})"
    if not section.summarized:
        return fold(title, section.entries)

    parts = [f"<h3>{title}</h3>", render_list(section.summarized)]
    if section.rest:
        parts.append(fold(f"{count(section.rest)} more", section.rest))
    return "\n".join(parts)


def render_part(part):
    blocks = [f"<h2>{escape(part.name)}</h2>"] if part.name else []
    if part.message:
        blocks.append(f"<p>{escape(part.message)}</p>")
    if part.overview:
        blocks.append(render_summary(part.overview))
    return "\n".join(blocks + [render_section(section) for section in part.sections])


def render(report):
    parts = map(render_part, report.outline(WIDTH))
    return "\n".join(['<div class="whatsnew">', *parts, "</div>"]) + "\n"
