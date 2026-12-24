from whatsnew.closure import compare_closures

STORE = f"/nix/store/{'0' * 32}-"


def compare(tmp_path, old, new):
    sources = []
    for name, paths in (("old", old), ("new", new)):
        source = tmp_path / name
        source.write_text("\n".join(STORE + path for path in paths))
        sources.append(source)
    return compare_closures(*sources)


def test_outputs_sources_and_unversioned_names_are_left_out(tmp_path):
    old = ["cat-1.0", "cat-1.0-man", "cat-1.0.tar.gz.drv", "unit-cat.service"]
    new = ["cat-1.0", "cat-1.0-dev", "cat-1.1.tar.gz.drv", "cat-1.1-fix.patch?rev=1.drv", "unit-dog.service"]
    assert compare(tmp_path, old, new) == {}


def test_versions(tmp_path):
    old = ["unrelated output", "cat-1.0.drv", "cat-2.0.drv", "toy-0-unstable-2026-12-01.drv"]
    new = ["cat-2.0.drv", "cat-3.0-go-modules.drv", "toy-0-unstable-2026-12-08.drv"]
    assert compare(tmp_path, old, new) == {
        "cat": (["1.0"], ["3.0"]),
        "toy": (["0-unstable-2026-12-01"], ["0-unstable-2026-12-08"]),
    }


def test_missing_closure_is_not_a_change(tmp_path):
    (tmp_path / "new").write_text(f"{STORE}cat-1.0")
    assert compare_closures(None, tmp_path / "new") == {}
    assert compare_closures(tmp_path, tmp_path / "new") == {}
