"""Compares the versions of everything in a generation, down to its dependencies."""

import re
import subprocess
from collections import defaultdict

STORE_NAME = re.compile(r"/nix/store/[0-9a-z]{32}-(.+?)(?:\.drv)?")
# Leaves out what follows the version, such as the name of an output.
VERSIONED = re.compile(r"(?P<name>.+?)-(?P<version>\d.*?)(?:-[a-z]+)*")
# The derivations of a system include the sources it's built from.
SOURCE = re.compile(r".+\.(?:tar\.\w+|tar|tgz|zip|crate|gem|patch|diff)(?:\?.*)?")


def list_closure(source):
    """Returns the store paths of a generation or derivation, or those listed in another file."""
    if source is None:
        return []
    if source.suffix != ".drv" and not source.is_dir():
        return source.read_text().split()

    try:
        query = subprocess.run(
            ["nix-store", "--query", "--requisites", source], capture_output=True, text=True, check=True
        )
    except (OSError, subprocess.CalledProcessError):
        return []
    return query.stdout.split()


def read_versions(paths):
    versions = defaultdict(set)
    for path in paths:
        name = STORE_NAME.fullmatch(path)[1]
        if not SOURCE.fullmatch(name) and (package := VERSIONED.fullmatch(name)):
            versions[package["name"]].add(package["version"])
    return versions


def compare_closures(old_source, new_source):
    """Returns the old and new versions of every package that differs, by name."""
    old, new = (read_versions(list_closure(source)) for source in (old_source, new_source))
    if not old or not new:
        return {}

    return {
        name: (sorted(old[name] - new[name]), sorted(new[name] - old[name]))
        for name in sorted(old.keys() | new.keys())
        if old[name] != new[name]
    }
