import argparse
import subprocess
import sys
from pathlib import Path

from whatsnew import github, html
from whatsnew.flake import compare_flake
from whatsnew.manifest import load_manifest
from whatsnew.markdown import render
from whatsnew.report import Comparison
from whatsnew.summaries import find_updates, summarize
from whatsnew.terminal import console, print_comparison, print_highlights


def parse_arguments():
    parser = argparse.ArgumentParser(
        prog="whatsnew",
        description="Shows which flake inputs, packages and options changed. "
        "Compares two generations, or without them every configuration of a flake with an older revision. "
        "In GitHub Actions, it also writes the job summary and comments on the pull request.",
    )
    parser.add_argument("old", type=Path, nargs="?", help="generation to compare from, or its whatsnew.json")
    parser.add_argument("new", type=Path, nargs="?", help="generation to compare to, or its whatsnew.json")
    parser.add_argument("--flake", type=Path, default=".", help="directory of the flake (default: the current one)")
    parser.add_argument(
        "--base",
        help="revision to compare the flake with (default: HEAD, or in GitHub Actions its first parent, "
        "which is the target branch of a pull request)",
    )
    parser.add_argument("--no-summary", action="store_true", help="don't summarize package updates with omp's model")

    parser.add_argument("--html", type=Path, metavar="FILE", help="also save the report on two generations as HTML")

    arguments = parser.parse_args()
    if arguments.old and not arguments.new:
        parser.error("pass two generations, or none to compare a flake")
    if arguments.html and not arguments.old:
        parser.error("--html needs two generations")
    return arguments


def find_comparisons(arguments):
    if arguments.old:
        return [Comparison(load_manifest(arguments.old), load_manifest(arguments.new))]

    base = arguments.base or ("HEAD^1" if github.is_github_actions() else "HEAD")
    with console.status("Evaluating the configurations", spinner="dots"):
        return compare_flake(arguments.flake, base)


def summarize_all(comparisons):
    """Returns the summaries of all updates, asking only once about those that several configurations share."""
    updates = list(dict.fromkeys(update for comparison in comparisons for update in find_updates(comparison)))
    if not updates:
        return {}

    try:
        with console.status("Summarizing updates (Ctrl-C to skip)", spinner="dots"):
            summaries = summarize(updates)
    except KeyboardInterrupt:
        return {}

    if summaries == {}:
        console.print("\n  The updates could not be summarized.", style="dim")
    return summaries or {}


def main():
    arguments = parse_arguments()
    try:
        comparisons = find_comparisons(arguments)
    except subprocess.CalledProcessError as error:
        sys.exit(f"error: {error.cmd[0]} failed, see above")
    if not comparisons:
        sys.exit("error: no configuration of the flake has whatsnew enabled")

    console.print("\n📋 [bold]What's new[/bold]")
    for comparison in comparisons:
        print_comparison(comparison)

    summaries = {} if arguments.no_summary else summarize_all(comparisons)
    highlights = [
        [(update, summaries[update]) for update in find_updates(comparison) if update in summaries]
        for comparison in comparisons
    ]
    if shown := list(dict.fromkeys(update for group in highlights for update, _ in group)):
        print_highlights([(update, summaries[update]) for update in shown])

    if arguments.html:
        arguments.html.write_text(html.render(comparisons[0], highlights[0]))
    if github.is_github_actions():
        github.publish(render(zip(comparisons, highlights, strict=True)))
