{ config, lib, ... }:
let
  cfg = config.whatsnew;
  isTerminfo = package: package.outputName or "out" == "terminfo";
in
{
  imports = [ ./common.nix ];

  config = lib.mkIf cfg.enable {
    whatsnew = {
      packages =
        lib.filter (package: !isTerminfo package) config.environment.systemPackages
        ++ lib.concatMap (user: user.packages) (lib.attrValues config.users.users)
        ++ lib.optional config.boot.kernel.enable config.boot.kernelPackages.kernel
        ++ lib.optional config.nix.enable config.nix.package
        ++ [ config.systemd.package ];

      ignoredOptions = [
        # Reported with versions and links as packages.
        "environment.systemPackages"
        # Contain or define the system this manifest is part of.
        "system.build"
        "system.systemBuilderCommands"
        # Fails to evaluate in containers, which have no kernel.
        "system.requiredKernelConfig"
        # Only affect test VMs, and hold whole NixOS configurations.
        "disko.tests"
        "virtualisation.vmVariant"
        "virtualisation.vmVariantWithBootLoader"
        "virtualisation.vmVariantWithDisko"
      ];
    };

    system.systemBuilderCommands = ''
      ln -s ${cfg.manifest} $out/whatsnew.json
    '';
  };
}
