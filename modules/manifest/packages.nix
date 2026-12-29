# Takes packages along with the module that runs each of them, or null.
{ lib, packages }:
let
  firstOrNull = value: lib.head (lib.toList value ++ [ null ]);

  describe =
    { package, module }:
    let
      meta = package.meta or { };
      changelog = firstOrNull (meta.changelog or null);
      # Only a fallback for a missing changelog; reading `nodejs.src` warns.
      src = lib.optionalAttrs (changelog == null) (package.src or { });
    in
    {
      name = lib.removeSuffix "-wrapped" (lib.removeSuffix "-wrapper" (lib.getName package));
      inherit module;
      value = {
        version = lib.getVersion package;
        description = meta.description or null;
        homepage = firstOrNull (meta.homepage or null);
        inherit changelog;
        repository = src.gitRepoUrl or null;
        rev = src.rev or null;
      };
    };

  merge =
    uses:
    (lib.head uses).value
    // {
      modules = lib.unique (lib.filter (module: module != null) (lib.catAttrs "module" uses));
    };
in
lib.mapAttrs (_: merge) (
  lib.groupBy (use: use.name) (lib.filter (use: use.value.version != "") (map describe packages))
)
