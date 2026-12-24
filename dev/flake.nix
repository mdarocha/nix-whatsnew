{
  description = "Inputs for the checks and development shell of nix-whatsnew";

  inputs = {
    home-manager = {
      url = "github:nix-community/home-manager";
      flake = false;
    };
    # The modules of these two use the nixpkgs of the main flake.
    devshell = {
      url = "github:numtide/devshell";
      inputs.nixpkgs.follows = "";
    };
    git-hooks = {
      url = "github:cachix/git-hooks.nix";
      inputs = {
        nixpkgs.follows = "";
        flake-compat.follows = "";
      };
    };
  };

  outputs = _: { };
}
