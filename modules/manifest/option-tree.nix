# Walks a tree of module options without touching values that may not evaluate.
{ lib, ignoredOptions }:
let
  inherit (lib) concatLists isOption mapAttrsToList;

  # Unused defaults may be broken or refer to the finished configuration.
  isSet = option: option.highestPrio < (lib.mkOptionDefault null).priority;

  # Aliases of renamed options have no default, and warn when read.
  hasSwitch = tree: isOption (tree.enable or null) && tree.enable ? default;

  switchIs =
    state: tree:
    let
      enable = builtins.tryEval tree.enable.value;
    in
    hasSwitch tree && enable.success && enable.value == state;
in
rec {
  inherit isSet;

  isIgnored = path: lib.elem (lib.showOption path) ignoredOptions;

  isDisabled = switchIs false;

  children =
    path: tree:
    lib.filterAttrs (name: _: !isIgnored (path ++ [ name ])) (removeAttrs tree [ "_module" ]);

  # What enabled modules run often isn't installed for the user.
  enabledPackages =
    let
      visit =
        path: tree:
        lib.optional (
          hasSwitch tree
          && isSet tree.enable
          && switchIs true tree
          && isOption (tree.package or null)
          && lib.isDerivation tree.package.value
        ) tree.package.value
        ++ concatLists (
          mapAttrsToList (name: node: lib.optionals (!isOption node) (visit (path ++ [ name ]) node)) (
            children path tree
          )
        );
    in
    visit [ ];
}
