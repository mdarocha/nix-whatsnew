# The data `whatsnew` compares: flake inputs, package versions, and the options
# set inside the flake.
{
  lib,
  options,
  flake,
  packages,
  ignoredOptions,
}:
let
  tree = import ./option-tree.nix { inherit lib ignoredOptions; };
in
{
  inputs = import ./inputs.nix { inherit lib flake; };
  packages = import ./packages.nix {
    inherit lib;
    packages = packages ++ tree.enabledPackages options;
  };
  options = import ./options.nix { inherit lib flake tree; } options;
}
