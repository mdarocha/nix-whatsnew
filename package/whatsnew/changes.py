from datetime import UTC, datetime

from rich.text import Text

from whatsnew.entries import CHANGED, Entry, Section, Update, change_kind, transition
from whatsnew.links import input_links, input_repository, package_links

SHORT_REV_LENGTH = 7


def changed_entries(old, new, make_entry, is_changed):
    return [
        make_entry(name, old.get(name), new.get(name))
        for name in sorted(old.keys() | new.keys(), key=str.casefold)
        if is_changed(old.get(name), new.get(name))
    ]


def input_label(locked):
    # Only Git revisions have one, and Nix can leave out the hash of those.
    label = (locked.get("rev") or locked["narHash"].removeprefix("sha256-"))[:SHORT_REV_LENGTH]
    if "lastModified" not in locked:
        return label
    return f"{label} ({datetime.fromtimestamp(locked['lastModified'], UTC).date()})"


def input_entry(name, old, new):
    entry = Entry(change_kind(old, new), name, links=input_links(old, new), url=input_repository(new or old))
    if old and new:
        entry.detail = transition(input_label(old), input_label(new))
        entry.update = Update(name, old.get("rev"), new.get("rev"))
    else:
        entry.detail = Text(input_label(new or old))
    return entry


def input_section(old, new):
    return Section("Flake inputs", changed_entries(old, new, input_entry, lambda a, b: a != b))


def revision_label(revision):
    # Of a package built from a tag, this is the whole reference. Only a commit can be cut.
    return revision.removeprefix("refs/tags/") if revision.startswith("refs/") else revision[:SHORT_REV_LENGTH]


def package_entry(name, old, new):
    package = new or old
    entry = Entry(change_kind(old, new), name, links=package_links(old, new), url=package["homepage"])
    if entry.kind is not CHANGED:
        entry.detail = Text(package["version"])
        entry.description = " ".join((package["description"] or "").split())
    elif old["version"] != new["version"]:
        entry.detail = transition(old["version"], new["version"])
        entry.update = Update(name, old["version"], new["version"])
    else:
        # Plugins built from a branch can keep a constant version such as `scm-5`.
        entry.detail = transition(*(revision_label(side["rev"]) for side in (old, new)))
    return entry


def package_changed(old, new):
    if not old or not new or old["version"] != new["version"]:
        return True

    return bool(old["rev"] and new["rev"] and old["rev"] != new["rev"])


def package_section(old, new):
    return Section("Packages", changed_entries(old, new, package_entry, package_changed))
