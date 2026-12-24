{ lib, pkgs, ... }:
{
  options.whatsnew.package = lib.mkOption {
    type = lib.types.package;
    default = pkgs.callPackage ../package { };
    defaultText = lib.literalMD "`whatsnew` built with your nixpkgs";
    description = "The `whatsnew` command. Use it to call `whatsnew` from your own scripts.";
  };
}
