import pytest
from conftest import make_input, make_package

from whatsnew import cli

OLD_REV, NEW_REV = "a" * 40, "b" * 40


def test_equal_manifests(whatsnew):
    assert "No changes." in whatsnew({}, {})


@pytest.mark.parametrize(("old", "new", "side"), [(None, {}, "old"), ({}, None, "new")])
def test_missing_manifest(whatsnew, old, new, side):
    assert f"the {side} configuration is missing" in whatsnew(old, new)


def test_empty_file_counts_as_missing(tmp_path, whatsnew):
    (tmp_path / "old").mkdir()
    (tmp_path / "old" / "whatsnew.json").touch()
    assert "the old configuration is missing" in whatsnew(None, {})


def test_mistyped_path_is_an_error(monkeypatch, capsys):
    monkeypatch.setattr("sys.argv", ["whatsnew", "/nowhere", "/"])
    with pytest.raises(SystemExit):
        cli.main()
    assert "/nowhere doesn't exist" in capsys.readouterr().err


def test_updated_input_links_to_comparison(whatsnew):
    output = whatsnew({"inputs": {"cat": make_input(OLD_REV)}}, {"inputs": {"cat": make_input(NEW_REV)}})
    assert "~ cat  aaaaaaa (2026-12-18) → bbbbbbb (2026-12-18)" in output
    assert f"changes: https://github.com/octo/cat/compare/{OLD_REV}...{NEW_REV}" in output


def test_channel_tarball_links_to_nixpkgs(whatsnew):
    url = "https://releases.nixos.org/nixos/unstable/nixos-27.05pre1.abc/nixexprs.tar.zst"
    old, new = ({"type": "tarball", "url": url, "narHash": "sha256-A", "rev": rev} for rev in (OLD_REV, NEW_REV))
    output = whatsnew({"inputs": {"nixpkgs": old}}, {"inputs": {"nixpkgs": new}})
    assert f"https://github.com/NixOS/nixpkgs/compare/{OLD_REV}...{NEW_REV}" in output


def test_input_without_revision_shows_its_hash(whatsnew):
    output = whatsnew({}, {"inputs": {"local": {"type": "path", "path": "/x", "narHash": "sha256-0123456789"}}})
    assert "+ local  0123456" in output


def test_locked_input_can_lack_a_hash(whatsnew):
    old, new = (make_input(rev) for rev in (OLD_REV, NEW_REV))
    del old["narHash"], new["narHash"]
    assert "~ cat  aaaaaaa (2026-12-18) → bbbbbbb" in whatsnew({"inputs": {"cat": old}}, {"inputs": {"cat": new}})


@pytest.mark.parametrize("host", ["github.com", "codeberg.org"])
def test_updated_package_links_to_changelog_and_tags(whatsnew, host):
    old, new = (
        make_package(version, changelog=f"https://{host}/octo/cat/releases/tag/v{version}")
        for version in ("1.2.3", "1.3.0")
    )
    output = whatsnew({"packages": {"cat": old}}, {"packages": {"cat": new}})
    assert "~ cat  1.2.3 → 1.3.0" in output
    assert f"changelog: https://{host}/octo/cat/releases/tag/v1.3.0" in output
    assert f"changes: https://{host}/octo/cat/compare/v1.2.3...v1.3.0" in output


def test_gitlab_comparison(whatsnew):
    old, new = (make_package(rev, repository="https://gitlab.com/octo/cat.git", rev=rev) for rev in ("v1", "v2"))
    output = whatsnew({"packages": {"cat": old}}, {"packages": {"cat": new}})
    assert "https://gitlab.com/octo/cat/-/compare/v1...v2" in output


def test_added_and_removed_packages(whatsnew):
    added = make_package("1.0", description="A new tool", homepage="https://example.org")
    output = whatsnew({"packages": {"gone": make_package("0.1")}}, {"packages": {"tool": added}})
    assert "- gone  0.1" in output
    assert "+ tool  1.0  A new tool" in output
    assert "homepage: https://example.org" in output


def test_description_stays_on_one_line(whatsnew):
    tool = make_package("1.0", description="A new\ntool\n")
    assert "+ tool  1.0  A new tool\n" in whatsnew({}, {"packages": {"tool": tool}})


def test_constant_version_shows_revisions(whatsnew):
    old, new = (make_package("scm-5", rev=rev) for rev in (OLD_REV, NEW_REV))
    assert "~ plugin  aaaaaaa → bbbbbbb" in whatsnew({"packages": {"plugin": old}}, {"packages": {"plugin": new}})


def test_constant_version_shows_whole_tags(whatsnew):
    old, new = (make_package("1.24", rev=rev) for rev in ("refs/tags/1.24.0", "refs/tags/1.24.2"))
    assert "~ modem  1.24.0 → 1.24.2" in whatsnew({"packages": {"modem": old}}, {"packages": {"modem": new}})
