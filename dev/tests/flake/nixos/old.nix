{ lib, ... }:
{
  imports = [ ./cat.nix ];

  networking.hostName = "old";
  environment.etc = {
    note.source = ../note.txt;
    ignored.text = "old";
  };
  users.motd = lib.mkIf false "never shown";
}
