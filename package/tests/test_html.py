from conftest import make_package

from whatsnew.entries import SummaryLine, Update
from whatsnew.html import render
from whatsnew.report import Comparison, Report


def manifest(version, homepage, sound):
    return {
        "inputs": {},
        "packages": {"cat": make_package(version, changelog="https://example.org/log", homepage=homepage)},
        "options": {"cat.sound": [sound]},
    }


def test_report():
    old = manifest("1.0", "https://example.org", "meow")
    new = manifest("2.0", "https://example.org", "purr")
    summaries = {Update("cat", "1.0", "2.0"): [SummaryLine("`<purrs>` <b>now</b>.", "security")]}

    assert render(Report([Comparison(old, new)], summaries)) == (
        '<div class="whatsnew">\n'
        "<h3>Packages (1)</h3>\n<ul>\n"
        '<li class="changed"><a href="https://example.org">cat</a> <code>1.0 → 2.0</code>'
        ' <a href="https://example.org/log">changelog</a>'
        ' <ul class="summary"><li class="security"><strong>Security:</strong> <code>&lt;purrs&gt;</code>'
        " &lt;b&gt;now&lt;/b&gt;.</li></ul></li>\n"
        "</ul>\n"
        "<details>\n<summary>Options (1)</summary>\n<ul>\n"
        '<li class="changed">cat.sound <code>meow → purr</code></li>\n'
        "</ul>\n</details>\n"
        "</div>\n"
    )


def test_nothing_to_compare():
    assert "Nothing to compare" in render(Report([Comparison(None, manifest("1.0", None, "meow"))]))


def test_only_web_links():
    old = manifest("1.0", "javascript:alert(1)", "meow")
    new = manifest("2.0", "javascript:alert(1)", "<script>")
    page = render(Report([Comparison(old, new)]))
    assert "javascript:" not in page
    assert "<script>" not in page


def test_file(whatsnew, tmp_path):
    page = tmp_path / "report.html"
    package = {"cat": make_package("1.0")}
    output = whatsnew({"packages": package}, {}, "--html", str(page))
    assert "- cat" in output
    assert '<li class="removed">cat' in page.read_text()
