from conftest import make_input, make_package

from whatsnew.entries import SummaryLine, Update
from whatsnew.markdown import MAX_GROUP_SIZE, code, escape, render
from whatsnew.report import Comparison, Report


def manifest(**parts):
    return {"inputs": {}, "packages": {}, "options": {}, **parts}


def test_report():
    old = manifest(
        packages={"cat": make_package("1.0", changelog="https://example.org/log"), "dog": make_package("1|0")},
        options={"cat.sound": ["meow"], "cat.toys": [["ball"]], "cat.age": [1]},
    )
    new = manifest(
        packages={"cat": make_package("2.0", changelog="https://example.org/log"), "dog": make_package("1|1")},
        options={"cat.sound": ["purr"], "cat.toys": [["ball", "mouse"]], "cat.age": [2]},
    )
    summaries = {
        Update("cat", "1.0", "2.0"): [
            SummaryLine("Purrs now."),
            SummaryLine("`nap_time` *moved*.", "breaking", ["home"]),
        ]
    }

    assert render(Report([Comparison(old, new, "home")], summaries)) == (
        "## 📋 What's new\n\n"
        "### home\n\n"
        "#### Packages (2)\n\n"
        "🟡 **`cat`** `1.0 → 2.0` · [changelog](https://example.org/log)\n\n"
        "> - Purrs now.\n"
        "> - **Breaking:** `nap_time` \\*moved\\*. (home)\n\n"
        "<details>\n<summary>1 more</summary>\n\n"
        "|  | Name | Version | Details |\n"
        "| - | - | - | - |\n"
        "| 🟡 | `dog` | `1\\|0 → 1\\|1` |  |\n\n"
        "</details>\n\n"
        "<details>\n<summary><b>Options</b> (3)</summary>\n\n"
        "- 🟡 `cat.toys`\n"
        "  ```diff\n"
        "  + mouse\n"
        "  ```\n\n"
        "|  | Option | Value |\n"
        "| - | - | - |\n"
        "|  | **`cat`** |  |\n"
        "| 🟡 | `age` | `1 → 2` |\n"
        "| 🟡 | `sound` | `meow → purr` |\n\n"
        "</details>\n"
    )


def option_rows(*names):
    page = render(Report([Comparison(manifest(), manifest(options={name: [1] for name in names}))]))
    return [line.split(" | ")[1] for line in page.splitlines() if line.startswith("| ")][2:]


def test_many_options_are_grouped_by_the_start_of_their_names():
    cats = [f'cats."tom.cat".toy{index:02}' for index in range(MAX_GROUP_SIZE)]
    dogs = [f"dogs.rex.bone{index}" for index in range(2)]

    assert option_rows(*cats, *dogs, "dogs.max.bone", "zoo.open") == [
        "`zoo.open`",
        '**`cats."tom.cat"`**',
        *(f"`toy{index:02}`" for index in range(MAX_GROUP_SIZE)),
        "**`dogs`**",
        "`max.bone`",
        "`rex.bone0`",
        "`rex.bone1`",
    ]


def test_only_diffs_need_no_table():
    old, new = (manifest(options={"cat.toys": [toys]}) for toys in (["ball"], ["mouse"]))
    page = render(Report([Comparison(old, new)]))
    assert "- 🟡 `cat.toys`\n  ```diff\n  - ball\n  + mouse\n  ```\n\n</details>" in page
    assert "| Option |" not in page


def test_single_option_keeps_its_whole_name():
    assert option_rows("cat.sound") == ["`cat.sound`"]


def test_option_above_many_others_is_grouped_with_them():
    below = [f"cat.toys.ball{index:02}" for index in range(MAX_GROUP_SIZE)]
    assert option_rows("cat.toys", *below)[:3] == ["**`cat`**", "`toys`", "`toys.ball00`"]


def test_homepage_is_linked_once():
    new = manifest(packages={"cat": make_package("1.0", homepage="https://example.org")})
    assert render(Report([Comparison(manifest(), new)])).count("https://example.org") == 1


def test_unchanged_configuration():
    same = manifest(inputs={"cat": make_input("a" * 40)})
    assert render(Report([Comparison(same, same, "home")])) == "## 📋 What's new\n\n### home\n\nNo changes.\n"


def test_nothing_is_repeated_for_the_configurations_of_a_flake():
    old = manifest(inputs={"cats": make_input("a" * 40)}, packages={"cat": make_package("1.0")})
    new = manifest(inputs={"cats": make_input("b" * 40)}, packages={"cat": make_package("2.0")})
    comparisons = [Comparison(old, new, name) for name in ("home", "work")]
    unchanged = Comparison({**new, "inputs": old["inputs"]}, new, "garden")

    summaries = {
        Update("cat", "1.0", "2.0"): [SummaryLine("Purrs now.")],
        Update("cats", "a" * 40, "b" * 40): [SummaryLine("New toys.")],
    }

    page = render(Report([*comparisons, unchanged], summaries))

    assert page.count("Flake inputs") == page.count("> - New toys.") == page.count("> - Purrs now.") == 1
    assert page.index("New toys.") < page.index("### home") < page.index("Purrs now.") < page.index("### work")
    assert page.count("`1.0 → 2.0`") == 2
    assert "### garden\n\nNo other changes." in page


def test_text_cannot_break_out_of_the_markup():
    assert code("a`b") == "``a`b``"
    assert code("`a`") == "`` `a` ``"
    assert escape("<img> [x](y) @octo #1") == "\\<img\\> \\[x\\](y) @<!-- -->octo #<!-- -->1"
