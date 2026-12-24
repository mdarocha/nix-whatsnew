import difflib
import json
import re
from collections import defaultdict

from rich.text import Text

from whatsnew.terminal import ADDED, CHANGED, change_kind, console, print_title

MAX_DIFF_LINES = 8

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
    return values


def show(value):
    return value if isinstance(value, str) and value else json.dumps(value, ensure_ascii=False)


def show_short(value):
    """Leaves out the hash of a file, which only tells versions of it apart."""
    text = show(value)
    repo_file = REPO_FILE.fullmatch(text)
    return repo_file[1] if repo_file else text


def summarize(value):
    first, *rest = show_short(value).splitlines()
    return f"{first} … ({len(rest) + 1} lines)" if rest else first


def fit(text, indent):
    line = Text(text)
    line.truncate(max(console.width - indent, 20), overflow="ellipsis")
    return line


def diff_lines(old, new):
    old_lines, new_lines = (
        [show(item) for item in value] if isinstance(value, list) else show(value).splitlines() for value in (old, new)
    )
    changes = difflib.unified_diff(old_lines, new_lines, n=0, lineterm="")
    return [line for line in list(changes)[2:] if not line.startswith("@@")]


def describe_change(old, new, width):
    """Returns the change on one line, or None when it needs a diff."""
    old_file, new_file = (REPO_FILE.fullmatch(show(value)) for value in (old, new))
    if old_file and new_file and old_file[1] == new_file[1]:
        return Text.assemble((new_file[1], "dim"), " contents changed")

    if isinstance(old, list) and isinstance(new, list):
        return None

    if "\n" not in show(old) + show(new):
        inline = Text.assemble((show_short(old), "red"), (" → ", "dim"), (show_short(new), "green"))
        return inline if inline.cell_len <= width else None

    lines = diff_lines(old, new)
    if len(lines) <= MAX_DIFF_LINES:
        return None

    added = sum(line.startswith("+") for line in lines)
    return Text.assemble((f"+{added}", "green"), " ", (f"-{len(lines) - added}", "red"), " lines")


def print_option(kind, names, old, new):
    marker, color = kind
    header = Text.assemble("  ", (marker, f"bold {color}"), " ", (names[0], "bold"))
    if len(names) > 1:
        header.append(f" and {len(names) - 1} more", "dim")
    header.append("  ")

    if kind is not CHANGED:
        header.append_text(fit(summarize(new if kind is ADDED else old), header.cell_len))
        console.print(header, soft_wrap=True)
        return

    description = describe_change(old, new, console.width - header.cell_len)
    if description:
        console.print(Text.assemble(header, description), soft_wrap=True)
        return

    console.print(header, soft_wrap=True)
    lines = diff_lines(old, new)
    for line in lines[:MAX_DIFF_LINES]:
        text = fit(f"{line[0]} {line[1:]}", 6)
        text.stylize("green" if line.startswith("+") else "red")
        console.print(Text.assemble("      ", text), soft_wrap=True)
    if len(lines) > MAX_DIFF_LINES:
        console.print(Text(f"      … {len(lines) - MAX_DIFF_LINES} more", "dim"))


def print_options(old_options, new_options):
    # One edited file often reaches several options, such as a skill linked into every agent.
    groups = defaultdict(list)

    # Sorts derived options last, so the option they come from names the group.
    names = sorted(old_options.keys() | new_options.keys(), key=lambda name: (name.startswith(DERIVED_OPTIONS), name))
    for name in names:
        kind = change_kind(old_options.get(name), new_options.get(name))
        old, new = (merge_definitions(side[name]) if name in side else None for side in (old_options, new_options))
        if kind is CHANGED and old == new:
            continue

        shared = kind is CHANGED and REPO_FILE.fullmatch(show(new))
        groups[(show(old), show(new)) if shared else name].append((kind, name, old, new))

    if not groups:
        return

    print_title("Options", sum(map(len, groups.values())))
    for group in groups.values():
        kind, _, old, new = group[0]
        print_option(kind, [name for _, name, _, _ in group], old, new)
