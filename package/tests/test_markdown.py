from conftest import make_input, make_package

from whatsnew.markdown import code, escape, render
from whatsnew.report import SUMMARY_NOTE, Comparison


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
    comparison = Comparison(old, new, "home", package_summaries={"cat": ["Purrs now.", "`nap_time` *moved*."]})

    assert render([comparison]) == (
        "## 📋 What's new\n\n"
        f"> {SUMMARY_NOTE}\n\n"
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
    assert render([Comparison(same, same, "home")]) == "## 📋 What's new\n\n### home\n\nNo changes.\n"


def test_text_cannot_break_out_of_the_markup():
    assert code("a`b") == "``a`b``"
    assert code("`a`") == "`` `a` ``"
    assert escape("<img> [x](y) @octo") == "\\<img\\> \\[x\\](y) @<!-- -->octo"
