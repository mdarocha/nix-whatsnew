{ lib, packages }:
let
  firstOrNull = value: lib.head (lib.toList value ++ [ null ]);

  describe =
    package:
    let
      meta = package.meta or { };
      changelog = firstOrNull (meta.changelog or null);
      # Only a fallback for a missing changelog; reading `nodejs.src` warns.
      src = lib.optionalAttrs (changelog == null) (package.src or { });
    in
    {
      name = lib.removeSuffix "-wrapped" (lib.removeSuffix "-wrapper" (lib.getName package));
      value = {
        version = lib.getVersion package;
        description = meta.description or null;
        homepage = firstOrNull (meta.homepage or null);
        inherit changelog;
        repository = src.gitRepoUrl or null;
        rev = src.rev or null;
      };
    };
in
lib.listToAttrs (lib.filter ({ value, ... }: value.version != "") (map describe packages))
