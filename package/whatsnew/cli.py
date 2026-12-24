import argparse
import subprocess
import sys
from pathlib import Path

from whatsnew import github, html
from whatsnew.flake import compare_flake
from whatsnew.manifest import load_manifest
from whatsnew.markdown import render
from whatsnew.report import Comparison
from whatsnew.summaries import add_summaries
from whatsnew.terminal import console, print_comparison, print_header


def parse_arguments():
    parser = argparse.ArgumentParser(
        prog="whatsnew",
        description="Shows which flake inputs, packages and options changed. "
        "Compares two generations, or without them every configuration of a flake with an older revision. "
        "In GitHub Actions, it also writes the job summary and comments on the pull request.",
    )
    parser.add_argument("old", type=Path, nargs="?", help="generation to compare from, or its whatsnew.json")
    parser.add_argument("new", type=Path, nargs="?", help="generation to compare to, or its whatsnew.json")
    parser.add_argument(
        "--old-closure",
        type=Path,
        metavar="FILE",
        help="list of the store paths of the old generation, for when it's gone (`nix-store --query --requisites`)",
    )
    parser.add_argument("--flake", type=Path, default=".", help="directory of the flake (default: the current one)")
    parser.add_argument(
        "--base",
        help="revision to compare the flake with (default: HEAD, or in GitHub Actions its first parent, "
        "which is the target branch of a pull request)",
    )
    parser.add_argument("--no-summary", action="store_true", help="don't summarize updates with omp's model")
    parser.add_argument("--html", type=Path, metavar="FILE", help="also save the report on two generations as HTML")

    arguments = parser.parse_args()
    if arguments.old and not arguments.new:
        parser.error("pass two generations, or none to compare a flake")
    if arguments.html and not arguments.old:
        parser.error("--html needs two generations")
    return arguments


def generation_or_none(path):
    return path if path.is_dir() else None


def find_comparisons(arguments):
    if arguments.old:
        old_closure = arguments.old_closure or generation_or_none(arguments.old)
        closures = (old_closure, generation_or_none(arguments.new))
        return [Comparison(load_manifest(arguments.old), load_manifest(arguments.new), closures=closures)]

    base = arguments.base or ("HEAD^1" if github.is_github_actions() else "HEAD")
    with console.status("Evaluating the configurations", spinner="dots"):
        return compare_flake(arguments.flake, base)


def summarize(comparisons):
    try:
        with console.status("Summarizing updates (Ctrl-C to skip)", spinner="dots"):
            succeeded = add_summaries(comparisons)
    except KeyboardInterrupt:
        return

    if not succeeded:
        console.print("\n  The updates could not be summarized.", style="dim")


def main():
    arguments = parse_arguments()
    try:
        comparisons = find_comparisons(arguments)
    except subprocess.CalledProcessError as error:
        sys.exit(f"error: {error.cmd[0]} failed, see above")
    if not comparisons:
        sys.exit("error: no configuration of the flake has whatsnew enabled")

    if not arguments.no_summary:
        summarize(comparisons)

    print_header(any(comparison.has_summaries for comparison in comparisons))
    for comparison in comparisons:
        print_comparison(comparison)

    if arguments.html:
        arguments.html.write_text(html.render(comparisons[0]))
    if github.is_github_actions():
        github.publish(render(comparisons))
