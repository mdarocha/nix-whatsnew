"""Reads the manifests of a flake's configurations without building them."""

import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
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


def run(*command, cwd=None):
    return subprocess.run(command, cwd=cwd, stdout=subprocess.PIPE, text=True, check=True).stdout.strip()


def nix_string(value):
    return json.dumps(value).replace("$", "\\$")


def evaluate(flake, function):
    features = ("--extra-experimental-features", "nix-command flakes")
    return json.loads(run("nix", *features, "eval", "--json", f"{flake}#.", "--apply", function))


def at_revision(directory, revision):
    """Returns the reference of the flake in a directory at an older revision of its repository."""
    root = run("git", "rev-parse", "--show-toplevel", cwd=directory)
    parameters = {"rev": run("git", "rev-parse", "--verify", f"{revision}^{{commit}}", cwd=directory)}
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
        results = list(
            pool.map(lambda job: read_configuration(*job), [(side, pair) for pair in configurations for side in sides])
        )

    comparisons = [
        Comparison(old, new, name, (old_derivation, new_derivation))
        for (_, name), (old, old_derivation), (new, new_derivation) in zip(
            configurations, results[::2], results[1::2], strict=True
        )
    ]
    return [comparison for comparison in comparisons if comparison.old or comparison.new]
