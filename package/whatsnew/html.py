"""Renders a comparison as an unstyled HTML fragment, for embedding in a page."""

from html import escape

from whatsnew.compare import compare
from whatsnew.report import ADDED, CHANGED, REMOVED

WIDTH = 120
CLASSES = {ADDED: "added", REMOVED: "removed", CHANGED: "changed"}


def link(text, url):
    # Homepages come from package metadata, so keep other schemes such as javascript: out.
    if not (url or "").startswith(("https://", "http://")):
        return escape(text)
    return f'<a href="{escape(url)}">{escape(text)}</a>'


def render_list(items, attributes=""):
    return "\n".join([f"<ul{attributes}>", *items, "</ul>"])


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
        diff = "\n".join(text.plain for text in entry.lines)
        parts.append(f"<pre>{escape(diff)}</pre>")
    return f'<li class="{CLASSES[entry.kind]}">{" ".join(parts)}</li>'


def render_section(section):
    entries = render_list(map(render_entry, section.entries))
    return f"<details>\n<summary>{escape(section.title)} ({section.count})</summary>\n{entries}\n</details>"


def render_highlight(update, summary):
    lines = render_list(f"<li>{escape(line)}</li>" for line in summary)
    versions = escape(f"{update.old} → {update.new}")
    return f"<li>{link(update.name, update.changelog)} <code>{versions}</code>\n{lines}</li>"


def render(comparison, highlights):
    parts = []
    if highlights:
        parts.append(render_list((render_highlight(*pair) for pair in highlights), ' class="highlights"'))
    if comparison.problem:
        parts.append(f"<p>{escape(comparison.problem)}</p>")
    else:
        parts += map(render_section, compare(comparison, WIDTH))
    return "\n".join(['<div class="whatsnew">', *parts, "</div>"]) + "\n"
