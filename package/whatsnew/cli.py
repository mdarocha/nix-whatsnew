import argparse
from pathlib import Path

from whatsnew.changes import print_inputs, print_packages
from whatsnew.manifest import load_manifest
from whatsnew.options import print_options
from whatsnew.summaries import print_summaries
from whatsnew.terminal import console


def parse_arguments():
    parser = argparse.ArgumentParser(
        prog="whatsnew",
        description="Shows which flake inputs, packages and options changed between two generations.",
    )
    parser.add_argument("old", type=Path, help="generation to compare from, or its whatsnew.json")
    parser.add_argument("new", type=Path, help="generation to compare to, or its whatsnew.json")
    parser.add_argument("--no-summary", action="store_true", help="don't summarize package updates with omp")
    return parser.parse_args()


def main():
    arguments = parse_arguments()
    old, new = load_manifest(arguments.old), load_manifest(arguments.new)

    console.print("\n📋 [bold]What's new[/bold]")
    if not old or not new:
        side = "new" if old else "old"
        console.print(f"  The {side} generation was built without whatsnew, so there is nothing to compare.")
        return

    if old == new:
        console.print("  No changes.")
        return

    print_inputs(old["inputs"], new["inputs"])
    print_packages(old["packages"], new["packages"])
    print_options(old["options"], new["options"])
    if not arguments.no_summary:
        print_summaries(old["packages"], new["packages"])
