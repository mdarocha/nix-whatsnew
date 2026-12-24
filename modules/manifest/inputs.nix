{ lib, flake }:
let
  lockFile = "${flake}/flake.lock";
  lock = lib.importJSON lockFile;

  # Inputs that follow another one hold a path instead of a node name.
  ownInputs = lib.filterAttrs (_: lib.isString) (lock.nodes.${lock.root}.inputs or { });
in
lib.optionalAttrs (builtins.pathExists lockFile) (
  lib.mapAttrs (_: node: lock.nodes.${node}.locked) ownInputs
)
