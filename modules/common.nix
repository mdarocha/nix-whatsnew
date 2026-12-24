# Options shared by every kind of configuration that can hold a manifest.
{
  config,
  lib,
  options,
  pkgs,
  ...
}:
let
  inherit (lib) literalExpression mkOption types;
  cfg = config.whatsnew;
in
{
  imports = [ ./package.nix ];

  options.whatsnew = {
    enable = lib.mkEnableOption "recording what this configuration consists of, for `whatsnew` to compare";

    flake = mkOption {
      type = types.raw;
      example = literalExpression "inputs.self";
      description = "The flake this configuration is defined in. Only options set in its files are recorded.";
    };

    packages = mkOption {
      type = types.listOf types.package;
      default = [ ];
      example = literalExpression "[ pkgs.vimPlugins.lazy-nvim ]";
      description = ''
        Packages to report updates of, besides the installed ones and those in
        the options of enabled modules. Useful for what a wrapper hides.
      '';
    };

    ignoredOptions = mkOption {
      type = types.listOf types.str;
      default = [ ];
      example = [ "virtualisation.vmVariant" ];
      description = "Options to leave out, along with everything below them and the packages they hold.";
    };

    manifest = mkOption {
      type = types.package;
      internal = true;
      readOnly = true;
      description = "The file `whatsnew` compares, linked into the generation as `whatsnew.json`.";
    };
  };

  config.whatsnew = {
    ignoredOptions = [
      "assertions"
      "warnings"
      "whatsnew"
    ];

    # Without its context, the manifest doesn't keep the packages it names alive.
    manifest = pkgs.writeText "whatsnew.json" (
      builtins.unsafeDiscardStringContext (
        builtins.toJSON (
          import ./manifest {
            inherit lib options;
            inherit (cfg) flake packages ignoredOptions;
          }
        )
      )
    );
  };
}
