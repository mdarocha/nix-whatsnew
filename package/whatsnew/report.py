from dataclasses import dataclass, field
from functools import cached_property
from pathlib import Path

from whatsnew.changes import input_section, package_section
from whatsnew.closure import compare_closures, find_references
from whatsnew.options import option_section


@dataclass
class Comparison:
    """The manifests of one configuration, None where it has none."""

    old: dict | None
    new: dict | None
    name: str | None = None
    # What to read the old and new store paths from, see `read_closure`.
    closures: tuple[Path | None, Path | None] = (None, None)

    @property
    def problem(self):
        """Says why the manifests can't be compared, or returns None."""
        if self.old and self.new:
            return None
        side = "new" if self.old else "old"
        return f"Nothing to compare, because the {side} configuration is missing or doesn't use whatsnew."

    @property
    def packages(self):
        return package_section(self.old["packages"], self.new["packages"])

    @cached_property
    def closure_changes(self):
        return compare_closures(*self.closures)

    @cached_property
    def references(self):
        return find_references(self.closures[1])

    def options(self, width, **limits):
        return option_section(self.old["options"], self.new["options"], width, **limits)


@dataclass
class Part:
    """A part of the report, under the name of a configuration if there are several."""

    name: str | None = None
    message: str | None = None
    # What the changes do as a whole, as `SummaryLine`s.
    overview: list = field(default_factory=list)
    sections: list = field(default_factory=list)


@dataclass
class Report:
    comparisons: list
    # What a model says, as lines by `Update`.
    summaries: dict = field(default_factory=dict)
    # What a model says about the changed options, as lines by the name of the configuration.
    overviews: dict = field(default_factory=dict)

    @property
    def comparable(self):
        return [comparison for comparison in self.comparisons if not comparison.problem]

    @property
    def inputs(self):
        """The changed flake inputs, which configurations of one flake share."""
        if not self.comparable:
            return input_section({}, {})
        first = self.comparable[0]
        return input_section(first.old["inputs"], first.new["inputs"])

    def outline(self, width):
        """Returns the parts to show, without repeating what configurations share. Cuts text to the width."""
        inputs = self.inputs
        parts = [Part(sections=[inputs])] if inputs.entries else []
        for comparison in self.comparisons:
            if comparison.problem:
                parts.append(Part(comparison.name, comparison.problem))
                continue

            sections = [section for section in (comparison.packages, comparison.options(width)) if section.entries]
            message = None if sections else "No other changes." if inputs.entries else "No changes."
            parts.append(Part(comparison.name, message, sections=sections))

        overviews = dict(self.overviews)
        for part in parts:
            # The part with the inputs has no name, like a configuration on its own.
            part.overview = overviews.pop(part.name, [])

        unused = dict(self.summaries)
        for entry in (entry for part in parts for section in part.sections for entry in section.entries):
            entry.summary = unused.pop(entry.update, [])
        return parts

    def changed_configurations(self, width):
        """Returns a complete part for every configuration that changed, with the inputs and summaries about it."""
        parts = []
        for comparison in self.comparisons:
            if comparison.problem:
                parts.append(Part(comparison.name, comparison.problem))
                continue

            inputs = self.inputs
            own = [section for section in (comparison.packages, comparison.options(width)) if section.entries]
            # An input can change without a difference in any system, such as one with tools for development.
            is_affected = None in comparison.closures or comparison.closure_changes
            if not own and not (inputs.entries and is_affected):
                continue

            sections = [inputs, *own] if inputs.entries else own
            for entry in (entry for section in sections for entry in section.entries):
                entry.summary = [
                    line._replace(systems=[])
                    for line in self.summaries.get(entry.update, [])
                    if not line.systems or comparison.name in line.systems
                ]
            parts.append(Part(comparison.name, overview=self.overviews.get(comparison.name, []), sections=sections))
        return parts
