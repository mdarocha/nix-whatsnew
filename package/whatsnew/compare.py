from dataclasses import dataclass, field

from whatsnew.changes import input_section, package_section
from whatsnew.options import option_section


@dataclass
class Part:
    """A part of the report, under the name of a configuration if there are several."""

    name: str | None = None
    message: str | None = None
    sections: list = field(default_factory=list)


def compare_configuration(comparison, summaries, width):
    sections = [
        package_section(comparison.old["packages"], comparison.new["packages"], summaries),
        option_section(comparison.old["options"], comparison.new["options"], width),
    ]
    return [section for section in sections if section.entries]


def outline(report, width):
    """Returns the parts of the report without repeating what configurations share. Text is cut to the width."""
    old_inputs, new_inputs = report.inputs
    inputs = input_section(old_inputs, new_inputs, report.input_summaries)
    parts = [Part(sections=[inputs])] if inputs.entries else []

    shown = {}
    for comparison in report.comparisons:
        if comparison.problem:
            parts.append(Part(comparison.name, comparison.problem))
            continue

        summaries = {name: lines for name, lines in comparison.package_summaries.items() if shown.get(name) != lines}
        shown |= summaries
        sections = compare_configuration(comparison, summaries, width)
        message = None if sections else "No other changes." if inputs.entries else "No changes."
        parts.append(Part(comparison.name, message, sections))
    return parts
