{ config, lib, ... }:
let
  cfg = config.whatsnew;
in
{
  imports = [ ./common.nix ];

  config = lib.mkIf cfg.enable {
    whatsnew = {
      inherit (config.home) packages;

      ignoredOptions = [
        # Defines the generation this manifest is part of.
        "home.extraBuilderCommands"
        # Reported with versions and links as packages.
        "home.packages"
      ];
    };

    home.extraBuilderCommands = ''
      ln -s ${cfg.manifest} $out/whatsnew.json
    '';
  };
}
