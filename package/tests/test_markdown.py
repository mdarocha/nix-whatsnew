from conftest import make_input, make_package

from whatsnew.markdown import code, escape, render
from whatsnew.report import Comparison
from whatsnew.summaries import Update


def manifest(**parts):
    return {"inputs": {}, "packages": {}, "options": {}, **parts}


def test_report():
    old = manifest(
        packages={"cat": make_package("1.0", changelog="https://example.org/log")},
        options={"cat.sound": ["meow"], "cat.toys": [["ball"]]},
    )
    new = manifest(
        packages={"cat": make_package("2.0", changelog="https://example.org/log")},
        options={"cat.sound": ["purr"], "cat.toys": [["ball", "mouse"]]},
    )
    update = Update("cat", "1.0", "2.0", "https://example.org/log")

    assert render([(Comparison(old, new, "home"), [(update, ["Purrs now."])])]) == (
        "## 📋 What's new\n\n"
        "### home\n\n"
        "**Highlights**\n\n"
        "- **[cat](https://example.org/log)** `1.0 → 2.0`\n"
        "  - Purrs now.\n\n"
        "<details>\n<summary><b>Packages</b> (1)</summary>\n\n"
        "- 🟡 `cat` `1.0 → 2.0` · [changelog](https://example.org/log)\n\n"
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
    assert render([(Comparison(same, same, "home"), [])]) == "## 📋 What's new\n\n### home\n\nNo changes.\n"


def test_text_cannot_break_out_of_the_markup():
    assert code("a`b") == "``a`b``"
    assert code("`a`") == "`` `a` ``"
    assert escape("<img> [x](y) @octo") == "\\<img\\> \\[x\\](y) @<!-- -->octo"
