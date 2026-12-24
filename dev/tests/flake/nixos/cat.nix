# Stands in for a module that belongs to the flake itself.
{ lib, ... }:
{
  options.cat.sound = lib.mkOption {
    type = lib.types.str;
    default = "meow";
  };
}
