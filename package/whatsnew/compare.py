from whatsnew.changes import input_section, package_section
from whatsnew.options import option_section


def compare(comparison, width):
    """Returns the sections with changes. Text is cut to the width."""
    old, new = comparison.old, comparison.new
    sections = [
        input_section(old["inputs"], new["inputs"], comparison.input_summaries),
        package_section(old["packages"], new["packages"], comparison.package_summaries),
        option_section(old["options"], new["options"], width),
    ]
    return [section for section in sections if section.entries]
