def options(**values):
    return {"options": {name.replace("__", "."): definitions for name, definitions in values.items()}}


def test_changed_value(whatsnew):
    output = whatsnew(options(services__cat__port=[1]), options(services__cat__port=[2]))
    assert "~ services.cat.port  1 → 2" in output


def test_added_and_removed_options(whatsnew):
    output = whatsnew(options(old=[True]), options(new=["on"]))
    assert "- old  true" in output
    assert "+ new  on" in output


def test_option_set_to_null_is_a_change(whatsnew):
    assert "~ shell  null → zsh" in whatsnew(options(shell=[None]), options(shell=["zsh"]))


def test_list_shows_only_changed_items(whatsnew):
    output = whatsnew(options(ports=[[80, 443]]), options(ports=[[80], [8080]]))
    assert "- 443" in output
    assert "+ 8080" in output
    assert " 80\n" not in output


def test_change_in_a_long_list_item_is_visible(whatsnew):
    old, new = ({"rule": "x" * 200, "port": port} for port in (80, 8080))
    output = whatsnew(options(rules=[[old]]), options(rules=[[new]]))
    assert '-   "port": 80\n' in output
    assert '+   "port": 8080\n' in output
    assert 'rule"' not in output


def test_lines_of_a_list_item_are_compared(whatsnew):
    output = whatsnew(options(scripts=[["eat\nnap"]]), options(scripts=[["eat\npurr"]]))
    assert "- nap\n" in output
    assert "+ purr\n" in output
    assert "eat" not in output


def test_equal_definitions_are_shown_once(whatsnew):
    assert "+ cat.enable  true\n" in whatsnew(options(), options(cat__enable=[True, True]))


def test_long_text_shows_line_counts(whatsnew):
    old, new = ("\n".join(f"{word} {number}" for number in range(20)) for word in ("old", "new"))
    assert "~ script  +20 -20 lines" in whatsnew(options(script=[old]), options(script=[new]))


def test_rebuilt_store_path_is_no_change(whatsnew):
    old, new = (f"/nix/store/{digit * 32}-cat-1.{digit}/bin/cat" for digit in "12")
    assert "Options" not in whatsnew(options(exec=[old]), options(exec=[new]))


def test_edited_file_is_listed_once(whatsnew):
    old, new = (
        options(**{"home__file__skill": [file], "programs__cat__skill": [file]})
        for file in ("skill.md (00000000)", "skill.md (11111111)")
    )
    assert "~ programs.cat.skill and 1 more  skill.md changed" in whatsnew(old, new)


def test_file_with_a_hash_on_one_side_only_is_no_change(whatsnew):
    assert "Options" not in whatsnew(options(exec=["<cat.json>"]), options(exec=["<cat.json> (11111111)"]))


def test_file_replaced_by_one_with_a_hash_is_a_change(whatsnew):
    output = whatsnew(options(exec=["<cat.json>"]), options(exec=["<dog.json> (11111111)"]))
    assert "~ exec  <cat.json> → <dog.json>\n" in output


def test_replaced_file_is_shown_without_its_hash(whatsnew):
    output = whatsnew(options(note=["old.txt (00000000)"]), options(note=["new.txt (11111111)"]))
    assert "~ note  old.txt → new.txt\n" in output
