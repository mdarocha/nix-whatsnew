{ inputs, ... }:
{
  imports = [
    inputs.devshell.flakeModule
    inputs.git-hooks.flakeModule
  ];

  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    {
      checks = {
        inherit (config.packages) whatsnew;
        screenshots = pkgs.callPackage ../docs/screenshots.nix { inherit (config.packages) whatsnew; };
      }
      // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux (import ./tests { inherit inputs lib pkgs; });

      pre-commit.settings.hooks = {
        actionlint.enable = true;
        deadnix.enable = true;
        nixfmt.enable = true;
        prettier = {
          enable = true;
          # Shows the output as it is.
          excludes = [ "^docs/screenshots/" ];
        };
        ruff.enable = true;
        ruff-format.enable = true;
        statix.enable = true;
      };

      devshells.default = {
        devshell = {
          name = "nix-whatsnew";
          startup.pre-commit = lib.noDepEntry config.pre-commit.installationScript;
          packages = [
            (pkgs.python3.withPackages (python: [
              python.pytest
              python.rich
            ]))
            pkgs.bun
            pkgs.nodejs
            pkgs.ruff
            config.pre-commit.settings.package
          ];
        };

        commands = [
          {
            name = "update-screenshots";
            help = "Rebuild the screenshots in the README";
            command = ''
              screenshots=$(nix build --no-link --print-out-paths "$PRJ_ROOT#checks.${pkgs.stdenv.hostPlatform.system}.screenshots")
              install -m 644 "$screenshots"/* "$PRJ_ROOT/docs/screenshots/"
            '';
          }
        ];
      };
    };
}
