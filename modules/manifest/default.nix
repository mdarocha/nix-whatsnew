# The data `whatsnew` compares: flake inputs, package versions, and the options
# set inside the flake.
{
  lib,
  options,
  flake,
  packages,
  ignoredOptions,
}:
let
  root = "${flake.sourceInfo or flake}/";
  isInFlake = file: lib.hasPrefix root (toString file);

  tree = import ./option-tree.nix { inherit lib ignoredOptions isInFlake; };
  modules = tree.enabledModules options;
  ownOptions = import ./options.nix {
    inherit
      lib
      root
      isInFlake
      tree
      ;
  } options;

  # The path of a file in the repository it comes from, such as `nixos/modules/config/users-groups.nix`. The
  # module of a flake can be followed by ", via option flake.nixosModules.default".
  sourcePath =
    file:
    let
      path = builtins.match "${builtins.storeDir}/[^/]+/([^,]+).*" (toString file);
    in
    lib.optionals (!isInFlake file && path != null) path;
in
{
  inputs = import ./inputs.nix { inherit lib flake; };
  packages = import ./packages.nix {
    inherit lib;
    packages =
      map (package: {
        inherit package;
        module = null;
      }) packages
      ++ lib.concatMap (
        module:
        map (package: {
          inherit package;
          module = module.name;
        }) module.packages
      ) modules;
  };
  options = ownOptions.definitions;
  machine = import ./machine.nix { inherit lib options; };
  modules = lib.unique (lib.catAttrs "name" (lib.filter (module: module.files != [ ]) modules));
  # Those of the enabled modules and of the options set in the flake, to tell which changes of an input matter.
  moduleFiles = lib.naturalSort (
    lib.unique (
      lib.concatMap sourcePath (lib.concatMap (module: module.files) modules ++ ownOptions.files)
    )
  );
}
