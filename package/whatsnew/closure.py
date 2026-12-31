"""Compares the versions of everything in a generation, down to its dependencies, and finds what needs them."""

import re
import subprocess
from collections import defaultdict

STORE_NAME = re.compile(r"^/nix/store/[0-9a-z]{32}-(.+?)(?:\.drv)?$", re.MULTILINE)
# Leaves out what follows the version, such as the name of an output.
VERSIONED = re.compile(r"(?P<name>.+?)-(?P<version>\d.*?)(?:-[a-z]+)*")
# The derivations of a system include the sources it's built from.
SOURCE = re.compile(r".+\.(?:tar\.\w+|tar|tgz|zip|crate|gem|patch|diff)(?:\?.*)?")
REFERENCE = re.compile(r'^"[0-9a-z]{32}-(.+?)" -> "[0-9a-z]{32}-(.+?)"', re.MULTILINE)


def query_store(query, path):
    """Returns the answer of `nix-store`, which is empty when the path is gone."""
    try:
        return subprocess.run(["nix-store", "--query", query, path], capture_output=True, text=True, check=True).stdout
    except (OSError, subprocess.CalledProcessError):
        return ""


def read_closure(source):
    """Returns the store paths of a generation or derivation, or those listed in another file, one per line."""
    if source is None:
        return ""
    if source.suffix != ".drv" and not source.is_dir():
        return source.read_text()
    return query_store("--requisites", source)


def split_name(name):
    """Returns the name and the version of a store path, which is None when it has none."""
    package = VERSIONED.fullmatch(name)
    return (package["name"], package["version"]) if package else (name, None)


def read_versions(source):
    versions = defaultdict(set)
    for name in STORE_NAME.findall(read_closure(source)):
        package, version = split_name(name)
        if version and not SOURCE.fullmatch(name):
            versions[package].add(version)
    return versions


def compare_closures(old_source, new_source):
    """Returns the old and new versions of every package that differs, by name."""
    old, new = read_versions(old_source), read_versions(new_source)
    if not old or not new:
        return {}

    return {
        name: (sorted(old[name] - new[name]), sorted(new[name] - old[name]))
        for name in sorted(old.keys() | new.keys())
        if old[name] != new[name]
    }


def find_references(generation):
    """Returns the names of what refers to each version of a package, by its name, and of what each package refers to.

    Empty for a derivation, which refers to everything it takes to build it.
    """
    dependents = defaultdict(lambda: defaultdict(set))
    dependencies = defaultdict(set)
    if generation is None or not generation.is_dir():
        return dependents, dependencies

    for name, dependent in REFERENCE.findall(query_store("--graph", generation)):
        package, version = split_name(name)
        dependent_package, _ = split_name(dependent)
        if version:
            # Keeps a version that only its own outputs refer to.
            dependents[package][version] |= {dependent_package} - {package}
        dependencies[dependent_package] |= {package} - {dependent_package}
    return dependents, dependencies
