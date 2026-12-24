from dataclasses import dataclass, field
from pathlib import Path

from whatsnew.changes import input_section, package_section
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

    def options(self, width):
        return option_section(self.old["options"], self.new["options"], width)


@dataclass
class Part:
    """A part of the report, under the name of a configuration if there are several."""

    name: str | None = None
    message: str | None = None
    sections: list = field(default_factory=list)


@dataclass
class Report:
    comparisons: list
    # What a model says, as lines by `Update`.
    summaries: dict = field(default_factory=dict)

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
            parts.append(Part(comparison.name, message, sections))

        unused = dict(self.summaries)
        for entry in (entry for part in parts for section in part.sections for entry in section.entries):
            entry.summary = unused.pop(entry.update, [])
        return parts
