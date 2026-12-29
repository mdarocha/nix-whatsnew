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
  # Aliases are left out like in `hasSwitch`; their packages are listed by the option they point to.
  isPackageList =
    option:
    option ? default && option.type.name == "listOf" && lib.hasInfix "package" option.type.description;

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

  # The modules that were turned on, with the files that declare them and the packages they hold. A module can
  # appear several times, and packages outside of any module have null as theirs.
  enabledModules =
    let
      # `enabled` is that of the closest module with a switch, or null outside of one.
      visitOption =
        scope: path: option:
        let
          packages = listedPackages option;
        in
        if option.type.name == "submodule" then
          lib.optionals (scope.enabled != false && isSet option && option ? valueMeta.configuration) (
            visit scope path option.valueMeta.configuration.options
          )
        else
          lib.optional
            (
              isPackageList option
              && (scope.enabled == true || scope.enabled == null && lib.any isInFlake option.declarations)
              && packages != [ ]
            )
            {
              inherit (scope) name;
              inherit packages;
              files = [ ];
            };

      visit =
        outer: path: tree:
        let
          scope =
            if hasSwitch tree then
              {
                name = lib.showOption path;
                enabled = isSet tree.enable && switchIs true tree;
              }
            else
              outer;
          visitChild =
            name: node: (if isOption node then visitOption else visit) scope (path ++ [ name ]) node;
        in
        lib.optional (hasSwitch tree && scope.enabled) {
          inherit (scope) name;
          files = tree.enable.declarations;
          packages = lib.optional (
            isOption (tree.package or null) && isDerivation tree.package.value
          ) tree.package.value;
        }
        ++ concatLists (mapAttrsToList visitChild (children path tree));
    in
    visit {
      name = null;
      enabled = null;
    } [ ];
}
