# Stands in for modules that belong to the flake itself.
{ lib, pkgs, ... }:
let
  toys = lib.mkOption {
    type = with lib.types; listOf (either package attrs);
    default = [ ];
  };
in
{
  imports = [
    # Reading an alias of a renamed option prints a warning.
    (lib.doRename {
      from = [
        "cat"
        "playthings"
      ];
      to = [
        "cat"
        "toys"
      ];
      visible = false;
      warn = false;
      use = _: abort "read a renamed option";
    })
  ];

  options = {
    cat = {
      inherit toys;
      sound = lib.mkOption {
        type = lib.types.str;
        default = "meow";
      };
    };
    dog = {
      enable = lib.mkEnableOption "dog";
      inherit toys;
    };
  };

  config.dog.toys = [ pkgs.cowsay ];
}
