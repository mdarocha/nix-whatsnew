# Stands in for modules that belong to the flake itself.
{ lib, pkgs, ... }:
let
  toys = lib.mkOption {
    type = with lib.types; listOf (either package attrs);
    default = [ ];
  };
in
{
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
