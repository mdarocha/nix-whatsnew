"""Reads the manifests of a flake's configurations without building them."""

import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from pathlib import Path
from urllib.parse import quote, urlencode

from whatsnew.manifest import parse_manifest
from whatsnew.report import Comparison

# Evaluating a configuration can take several gigabytes of memory.
PARALLEL_EVALUATIONS = 2

LIST_CONFIGURATIONS = """
outputs: map (kind: { inherit kind; names = builtins.attrNames (outputs.${kind} or { }); })
  [ "nixosConfigurations" "homeConfigurations" ]
"""
READ_CONFIGURATION = """
outputs:
let
  inherit (builtins.fromJSON %s) kind name;
  config = outputs.${kind}.${name}.config or { };
in
if config.whatsnew.enable or false then
  {
    manifest = config.whatsnew.manifest.text;
    # Fails on an assertion of the configuration.
    derivation = builtins.tryEval (config.system.build.toplevel or config.home.activationPackage).drvPath;
  }
else
  null
"""


class FlakeError(Exception):
    """Says why the configurations of a flake can't be compared."""


def run(*command, cwd=None):
    try:
        return subprocess.run(command, cwd=cwd, stdout=subprocess.PIPE, text=True, check=True).stdout.strip()
    except subprocess.CalledProcessError as error:
        raise FlakeError(f"{command[0]} failed, see above") from error


def find_commit(directory, revision):
    command = ["git", "rev-parse", "--verify", "--quiet", f"{revision}^{{commit}}"]
    result = subprocess.run(command, cwd=directory, stdout=subprocess.PIPE, text=True)
    if result.returncode != 0:
        raise FlakeError(f"{revision} is not in the checkout. For actions/checkout, set fetch-depth to 2.")
    return result.stdout.strip()


def nix_string(value):
    return json.dumps(value).replace("$", "\\$")


def evaluate(flake, function):
    features = ("--extra-experimental-features", "nix-command flakes")
    return json.loads(run("nix", *features, "eval", "--json", f"{flake}#.", "--apply", function))


def at_revision(directory, revision):
    """Returns the reference of the flake in a directory at an older revision of its repository."""
    root = run("git", "rev-parse", "--show-toplevel", cwd=directory)
    parameters = {"rev": find_commit(directory, revision)}
    if subdirectory := run("git", "rev-parse", "--show-prefix", cwd=directory).rstrip("/"):
        parameters["dir"] = subdirectory
    if run("git", "rev-parse", "--is-shallow-repository", cwd=directory) == "true":
        parameters["shallow"] = "1"
    return f"git+file://{quote(root)}?{urlencode(parameters)}"


def list_configurations(flake):
    return [(group["kind"], name) for group in evaluate(flake, LIST_CONFIGURATIONS) for name in group["names"]]


def read_configuration(flake, configuration):
    """Returns the manifest and the derivation of a configuration, None where it has none."""
    kind, name = configuration
    result = evaluate(flake, READ_CONFIGURATION % nix_string(json.dumps({"kind": kind, "name": name})))
    if not result:
        return None, None

    derivation = result["derivation"]
    return parse_manifest(result["manifest"]), Path(derivation["value"]) if derivation["success"] else None


def compare_flake(directory, revision):
    """Compares every configuration that uses whatsnew with its state at an older revision."""
    sides = (at_revision(directory, revision), str(directory.resolve()))
    configurations = sorted(set().union(*map(list_configurations, sides)), key=lambda pair: pair[1])

    with ThreadPoolExecutor(PARALLEL_EVALUATIONS) as pool:
        old, new = [pool.map(partial(read_configuration, side), configurations) for side in sides]

    comparisons = [
        Comparison(old_manifest, new_manifest, name, (old_derivation, new_derivation))
        for (_, name), (old_manifest, old_derivation), (new_manifest, new_derivation) in zip(
            configurations, old, new, strict=True
        )
        if old_manifest or new_manifest
    ]
    if not comparisons:
        raise FlakeError("no configuration of the flake has whatsnew enabled")
    return comparisons
