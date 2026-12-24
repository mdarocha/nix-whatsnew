# Walks a tree of module options without touching values that may not evaluate.
{
  lib,
  ignoredOptions,
  isInFlake,
}:
let
  inherit (lib)
    concatLists
    isDerivation
    isOption
    mapAttrsToList
    ;

  # Unused defaults may be broken or refer to the finished configuration.
  isSet =
    option:
    let
      # Reads the conditions of definitions, which can depend on options without a value.
      priority = builtins.tryEval option.highestPrio;
    in
    priority.success && priority.value < (lib.mkOptionDefault null).priority;

  # Aliases of renamed options have no default, and warn when read.
  hasSwitch = tree: isOption (tree.enable or null) && tree.enable ? default;

  switchIs =
    state: tree:
    let
      enable = builtins.tryEval tree.enable.value;
    in
    hasSwitch tree && enable.success && enable.value == state;
  isPackageList =
    option: option.type.name == "listOf" && lib.hasInfix "package" option.type.description;

  # Neovim plugins with settings are attribute sets.
  toPackages = map (item: item.plugin or item);

  listedPackages =
    option:
    let
      packages = builtins.tryEval (lib.filter isDerivation (toPackages option.value));
    in
    lib.optionals packages.success packages.value;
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
      # `enabled` is that of the closest module with a switch, or null outside of one.
      visitOption =
        enabled: path: option:
        if option.type.name == "submodule" then
          lib.optionals (enabled != false && isSet option && option ? valueMeta.configuration) (
            visit enabled path option.valueMeta.configuration.options
          )
        else
          lib.optionals (
            isPackageList option
            && (enabled == true || enabled == null && lib.any isInFlake option.declarations)
          ) (listedPackages option);

      visit =
        inherited: path: tree:
        let
          enabled = if hasSwitch tree then isSet tree.enable && switchIs true tree else inherited;
          visitChild =
            name: node: (if isOption node then visitOption else visit) enabled (path ++ [ name ]) node;
        in
        lib.optional (
          hasSwitch tree && enabled && isOption (tree.package or null) && isDerivation tree.package.value
        ) tree.package.value
        ++ concatLists (mapAttrsToList visitChild (children path tree));
    in
    visit null [ ];
}
