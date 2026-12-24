from dataclasses import dataclass, field
from datetime import UTC, datetime

from rich.style import Style
from rich.text import Text

from whatsnew.links import input_links, input_repository, package_links
from whatsnew.terminal import CHANGED, change_kind, console, print_title, transition

SHORT_REV_LENGTH = 7
MAX_DETAIL_WIDTH = 28


@dataclass
class Entry:
    kind: tuple
    name: str
    detail: Text
    links: list = field(default_factory=list)
    url: str | None = None
    description: str | None = None


def print_entries(title, entries):
    if not entries:
        return

    print_title(title, len(entries))
    name_width = max(len(entry.name) for entry in entries)
    detail_width = min(max(entry.detail.cell_len for entry in entries), MAX_DETAIL_WIDTH)

    for entry in entries:
        marker, color = entry.kind
        line = Text.assemble("  ", (marker, f"bold {color}"), " ", (entry.name, Style(bold=True, link=entry.url)))
        line.append(" " * (name_width - len(entry.name) + 2))
        line.append_text(entry.detail)

        # Hyperlinks are lost outside a terminal, so spell the addresses out there.
        if console.is_terminal:
            line.append(" " * (max(detail_width - entry.detail.cell_len, 0) + 2))
            for index, (label, address) in enumerate(entry.links):
                line.append(" · " if index else "", "dim")
                line.append(label, Style(color="blue", underline=True, link=address))
        if entry.description:
            line.append(f"  {entry.description}", "dim")
        if not console.is_terminal:
            for label, address in entry.links:
                line.append(f"\n      {label}: {address}")

        console.print(line, soft_wrap=True)


def changed_entries(old, new, make_entry, is_changed):
    return [
        make_entry(name, old.get(name), new.get(name))
        for name in sorted(old.keys() | new.keys(), key=str.casefold)
        if is_changed(old.get(name), new.get(name))
    ]


def input_label(locked):
    # Only Git revisions have one; other inputs are known by their date or hash.
    label = locked.get("rev", locked["narHash"].removeprefix("sha256-"))[:SHORT_REV_LENGTH]
    if "lastModified" not in locked:
        return label
    return f"{label} ({datetime.fromtimestamp(locked['lastModified'], UTC).date()})"


def input_entry(name, old, new):
    detail = transition(input_label(old), input_label(new)) if old and new else Text(input_label(new or old))
    return Entry(change_kind(old, new), name, detail, input_links(old, new), input_repository(new or old))


def print_inputs(old, new):
    print_entries("Flake inputs", changed_entries(old, new, input_entry, lambda a, b: a != b))


def package_entry(name, old, new):
    package = new or old
    links = package_links(old, new)

    if old and new:
        # Plugins built from a branch can keep a constant version such as `scm-5`.
        key = "rev" if old["version"] == new["version"] else "version"
        before, after = (side[key][:SHORT_REV_LENGTH] if key == "rev" else side[key] for side in (old, new))
        return Entry(CHANGED, name, transition(before, after), links, package["homepage"])

    detail = Text(package["version"])
    return Entry(change_kind(old, new), name, detail, links, package["homepage"], package["description"])


def package_changed(old, new):
    if not old or not new or old["version"] != new["version"]:
        return True

    return bool(old["rev"] and new["rev"] and old["rev"] != new["rev"])


def print_packages(old, new):
    print_entries("Packages", changed_entries(old, new, package_entry, package_changed))
