from datetime import UTC, datetime

from rich.text import Text

from whatsnew.links import input_links, input_repository, package_links
from whatsnew.report import CHANGED, Entry, Section, change_kind, transition

SHORT_REV_LENGTH = 7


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


def make_section(title, entries, summaries):
    for entry in entries:
        entry.summary = summaries.get(entry.name, [])
    return Section(title, entries)


def input_section(old, new, summaries):
    return make_section("Flake inputs", changed_entries(old, new, input_entry, lambda a, b: a != b), summaries)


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


def package_section(old, new, summaries):
    return make_section("Packages", changed_entries(old, new, package_entry, package_changed), summaries)
