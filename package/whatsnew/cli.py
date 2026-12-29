import argparse
import subprocess
import sys
from pathlib import Path

from whatsnew import github, html
from whatsnew.flake import FlakeError, compare_flake
from whatsnew.manifest import load_manifest
from whatsnew.markdown import render_configurations
from whatsnew.report import Comparison, Report
from whatsnew.summaries import request_summaries
from whatsnew.terminal import console, print_report

# What shells report for a program that Ctrl-C stopped.
INTERRUPTED = 130


def existing_path(text):
    path = Path(text)
    if not path.exists():
        raise argparse.ArgumentTypeError(f"{path} doesn't exist")
    return path


def parse_arguments():
    parser = argparse.ArgumentParser(
        prog="whatsnew",
        description="Shows which flake inputs, packages and options changed. "
        "Compares two generations, or without them every configuration of a flake with an older revision. "
        "In GitHub Actions, it also writes the job summary and comments on the pull request.",
    )
    parser.add_argument("old", type=existing_path, nargs="?", help="generation to compare from, or its whatsnew.json")
    parser.add_argument("new", type=existing_path, nargs="?", help="generation to compare to, or its whatsnew.json")
    parser.add_argument(
        "--old-closure",
        type=existing_path,
        metavar="FILE",
        help="list of the store paths of the old generation, for when it's gone (`nix-store --query --requisites`)",
    )
    parser.add_argument(
        "--flake", type=existing_path, default=".", help="directory of the flake (default: the current one)"
    )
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


def summarize(report):
    try:
        with console.status("Summarizing updates (Ctrl-C to skip)", spinner="dots"):
            # A pull request can change the configuration only, and its comment shows the values of options anyway.
            return request_summaries(report, with_overviews=github.is_github_actions())
    except KeyboardInterrupt:
        pass
    except (OSError, subprocess.SubprocessError, ValueError):
        console.print("\n  The updates could not be summarized.", style="dim")
    return {}, {}


def main():
    arguments = parse_arguments()
    try:
        report = Report(find_comparisons(arguments))
    except FlakeError as error:
        sys.exit(f"error: {error}")
    except KeyboardInterrupt:
        sys.exit(INTERRUPTED)

    if not arguments.no_summary:
        report.summaries, report.overviews = summarize(report)

    print_report(report)

    if arguments.html:
        arguments.html.write_text(html.render(report))
    if github.is_github_actions():
        github.publish(render_configurations(report))
