from conftest import make_package

from whatsnew.html import render
from whatsnew.report import Comparison
from whatsnew.summaries import Update


def manifest(version, homepage, sound):
    return {
        "inputs": {},
        "packages": {"cat": make_package(version, changelog="https://example.org/log", homepage=homepage)},
        "options": {"cat.sound": [sound]},
    }


def test_report():
    old = manifest("1.0", "https://example.org", "meow")
    new = manifest("2.0", "https://example.org", "purr")
    update = Update("cat", "1.0", "2.0", "https://example.org/log")

    assert render(Comparison(old, new), [(update, ["Purrs <b>now</b>."])]) == (
        '<div class="whatsnew">\n'
        '<ul class="highlights">\n'
        '<li><a href="https://example.org/log">cat</a> <code>1.0 → 2.0</code>\n'
        "<ul>\n<li>Purrs &lt;b&gt;now&lt;/b&gt;.</li>\n</ul></li>\n"
        "</ul>\n"
        "<details>\n<summary>Packages (1)</summary>\n<ul>\n"
        '<li class="changed"><a href="https://example.org">cat</a> <code>1.0 → 2.0</code>'
        ' <a href="https://example.org/log">changelog</a></li>\n'
        "</ul>\n</details>\n"
        "<details>\n<summary>Options (1)</summary>\n<ul>\n"
        '<li class="changed">cat.sound <code>meow → purr</code></li>\n'
        "</ul>\n</details>\n"
        "</div>\n"
    )


def test_nothing_to_compare():
    assert "built without whatsnew" in render(Comparison(None, manifest("1.0", None, "meow")), [])


def test_only_web_links():
    old = manifest("1.0", "javascript:alert(1)", "meow")
    new = manifest("2.0", "javascript:alert(1)", "<script>")
    page = render(Comparison(old, new), [])
    assert "javascript:" not in page
    assert "<script>" not in page


def test_file(whatsnew, tmp_path):
    page = tmp_path / "report.html"
    package = {"cat": make_package("1.0")}
    output = whatsnew({"packages": package}, {}, "--html", str(page))
    assert "- cat" in output
    assert '<li class="removed">cat' in page.read_text()
