{
  description = "Shows what changed after applying a NixOS or Home Manager configuration";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-parts = {
      url = "github:hercules-ci/flake-parts";
      inputs.nixpkgs-lib.follows = "nixpkgs";
    };
  };

  outputs =
    inputs@{ flake-parts, ... }:
    flake-parts.lib.mkFlake { inherit inputs; } {
      imports = [ flake-parts.flakeModules.partitions ];

      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];

      flake = {
        nixosModules.default = ./modules/nixos.nix;
        homeModules.default = ./modules/home-manager.nix;
        devshellModules.default = ./modules/devshell.nix;
      };

      perSystem =
        { config, pkgs, ... }:
        {
          packages = {
            default = config.packages.whatsnew;
            whatsnew = pkgs.callPackage ./package { };
            screenshots = pkgs.callPackage ./docs/screenshots.nix { inherit (config.packages) whatsnew; };
          };
        };

      # Keeps the inputs only development needs out of the lock files of users.
      partitions.dev = {
        extraInputsFlake = ./dev;
        module = ./dev/flake-module.nix;
      };
      partitionedAttrs = {
        checks = "dev";
        devShells = "dev";
      };
    };
}
