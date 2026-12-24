from conftest import make_input, make_package

from whatsnew.entries import Update
from whatsnew.markdown import code, escape, render
from whatsnew.report import Comparison, Report


def manifest(**parts):
    return {"inputs": {}, "packages": {}, "options": {}, **parts}


def test_report():
    old = manifest(
        packages={"cat": make_package("1.0", changelog="https://example.org/log"), "dog": make_package("1|0")},
        options={"cat.sound": ["meow"], "cat.toys": [["ball"]]},
    )
    new = manifest(
        packages={"cat": make_package("2.0", changelog="https://example.org/log"), "dog": make_package("1|1")},
        options={"cat.sound": ["purr"], "cat.toys": [["ball", "mouse"]]},
    )
    summaries = {Update("cat", "1.0", "2.0"): ["Purrs now.", "`nap_time` *moved*."]}

    assert render(Report([Comparison(old, new, "home")], summaries)) == (
        "## 📋 What's new\n\n"
        "### home\n\n"
        "#### Packages (2)\n\n"
        "🟡 **`cat`** `1.0 → 2.0` · [changelog](https://example.org/log)\n\n"
        "> - Purrs now.\n"
        "> - `nap_time` \\*moved\\*.\n\n"
        "<details>\n<summary>1 more</summary>\n\n"
        "|  | Name | Version | Details |\n"
        "| - | - | - | - |\n"
        "| 🟡 | `dog` | `1\\|0 → 1\\|1` |  |\n\n"
        "</details>\n\n"
        "<details>\n<summary><b>Options</b> (2)</summary>\n\n"
        "- 🟡 `cat.sound` `meow → purr`\n"
        "- 🟡 `cat.toys`\n"
        "  ```diff\n"
        "  + mouse\n"
        "  ```\n\n"
        "</details>\n"
    )


def test_unchanged_configuration():
    same = manifest(inputs={"cat": make_input("a" * 40)})
    assert render(Report([Comparison(same, same, "home")])) == "## 📋 What's new\n\n### home\n\nNo changes.\n"


def test_nothing_is_repeated_for_the_configurations_of_a_flake():
    old = manifest(inputs={"cats": make_input("a" * 40)}, packages={"cat": make_package("1.0")})
    new = manifest(inputs={"cats": make_input("b" * 40)}, packages={"cat": make_package("2.0")})
    comparisons = [Comparison(old, new, name) for name in ("home", "work")]
    unchanged = Comparison({**new, "inputs": old["inputs"]}, new, "garden")

    summaries = {Update("cat", "1.0", "2.0"): ["Purrs now."], Update("cats", "a" * 40, "b" * 40): ["New toys."]}

    page = render(Report([*comparisons, unchanged], summaries))

    assert page.count("Flake inputs") == page.count("> - New toys.") == page.count("> - Purrs now.") == 1
    assert page.index("New toys.") < page.index("### home") < page.index("Purrs now.") < page.index("### work")
    assert page.count("`1.0 → 2.0`") == 2
    assert "### garden\n\nNo other changes." in page


def test_text_cannot_break_out_of_the_markup():
    assert code("a`b") == "``a`b``"
    assert code("`a`") == "`` `a` ``"
    assert escape("<img> [x](y) @octo #1") == "\\<img\\> \\[x\\](y) @<!-- -->octo #<!-- -->1"
