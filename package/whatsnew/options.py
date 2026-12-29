import difflib
import json
import re
from collections import defaultdict

from rich.text import Text

from whatsnew.entries import ADDED, CHANGED, Entry, Section, change_kind

MAX_DIFF_LINES = 8
MIN_TEXT_WIDTH = 20

# A file inside the flake, serialized with a hash of its contents.
REPO_FILE = re.compile(r"(.+) \([0-9a-z]{8}\)")

# Options that mostly hold files generated from other options.
DERIVED_OPTIONS = ("environment.etc.", "home.", "xdg.")


def merge_definitions(values):
    if len(values) == 1:
        return values[0]
    if all(isinstance(value, list) for value in values):
        return [item for value in values for item in value]
    if all(isinstance(value, str) for value in values):
        return "\n".join(values)
    return values[0] if all(value == values[0] for value in values) else values


def show(value):
    return value if isinstance(value, str) and value else json.dumps(value, ensure_ascii=False)


def show_short(value):
    """Leaves out the hash of a file, which only tells versions of it apart."""
    text = show(value)
    repo_file = REPO_FILE.fullmatch(text)
    return repo_file[1] if repo_file else text


def lacks_hash(old, new):
    """Whether only one side has a hash of the same file, which doesn't tell if its contents changed.

    Manifests of earlier versions of whatsnew lack the hashes of generated files.
    """
    hashed = [bool(REPO_FILE.fullmatch(show(value))) for value in (old, new)]
    return show_short(old) == show_short(new) and hashed[0] != hashed[1]


def summarize(value):
    first, *rest = show_short(value).splitlines()
    return f"{first} … ({len(rest) + 1} lines)" if rest else first


def fit(text, width):
    line = Text(text)
    line.truncate(max(width, MIN_TEXT_WIDTH), overflow="ellipsis")
    return line


def split_lines(value, width):
    if isinstance(value, list):
        return [line for item in value for line in split_lines(item, width)]
    if isinstance(value, dict) and len(show(value)) > width:
        # Says more than the outer braces when only some lines fit.
        return json.dumps(value, ensure_ascii=False, indent=2).splitlines()[1:-1]
    return show(value).splitlines()


def diff_lines(old, new, width):
    changes = difflib.unified_diff(split_lines(old, width), split_lines(new, width), n=0, lineterm="")
    return [line for line in list(changes)[2:] if not line.startswith("@@")]


def describe_change(old, new, width, max_lines):
    """Returns the change on one line, or None when it needs a diff."""
    if show_short(old) == show_short(new):
        return Text.assemble((show_short(new), "dim"), " changed")

    if isinstance(old, list) and isinstance(new, list):
        return None

    if "\n" not in show(old) + show(new):
        inline = Text.assemble((show_short(old), "red"), (" → ", "dim"), (show_short(new), "green"))
        return inline if inline.cell_len <= width else None

    lines = diff_lines(old, new, width)
    if len(lines) <= max_lines:
        return None

    added = sum(line.startswith("+") for line in lines)
    return Text.assemble((f"+{added}", "green"), " ", (f"-{len(lines) - added}", "red"), " lines")


def diff(old, new, width, max_lines):
    lines = diff_lines(old, new, width)
    shown = []
    for line in lines[:max_lines]:
        text = fit(f"{line[0]} {line[1:]}", width)
        text.stylize("green" if line.startswith("+") else "red")
        shown.append(text)

    if len(lines) > max_lines:
        shown.append(Text(f"… {len(lines) - max_lines} more", "dim"))
    return shown


def option_entry(kind, names, old, new, width, max_lines):
    entry = Entry(kind, names[0], more=len(names) - 1)
    available = width - entry.title().cell_len

    if kind is not CHANGED:
        entry.detail = fit(summarize(new if kind is ADDED else old), available)
    elif description := describe_change(old, new, available, max_lines):
        entry.detail = description
    else:
        entry.lines = diff(old, new, width, max_lines)
    return entry


def option_section(old_options, new_options, width, max_lines=MAX_DIFF_LINES):
    # One edited file often reaches several options, such as a skill linked into every agent.
    groups = defaultdict(list)

    # Sorts derived options last, so the option they come from names the group.
    names = sorted(old_options.keys() | new_options.keys(), key=lambda name: (name.startswith(DERIVED_OPTIONS), name))
    for name in names:
        kind = change_kind(old_options.get(name), new_options.get(name))
        old, new = (merge_definitions(side[name]) if name in side else None for side in (old_options, new_options))
        if kind is CHANGED and (old == new or lacks_hash(old, new)):
            continue

        shared = kind is CHANGED and REPO_FILE.fullmatch(show(new))
        groups[(show(old), show(new)) if shared else name].append((kind, name, old, new))

    entries = []
    for group in groups.values():
        kind, _, old, new = group[0]
        entries.append(option_entry(kind, [name for _, name, _, _ in group], old, new, width, max_lines))
    return Section("Options", entries, aligned=False)
