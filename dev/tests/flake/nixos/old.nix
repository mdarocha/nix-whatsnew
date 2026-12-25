{ lib, pkgs, ... }:
{
  imports = [ ./cat.nix ];

  networking.hostName = "old";
  environment.etc = {
    note.source = ../note.txt;
    generated.source = pkgs.writeText "generated" "old";
    ignored.text = "old";
  };
  users.motd = lib.mkIf false "never shown";
}
