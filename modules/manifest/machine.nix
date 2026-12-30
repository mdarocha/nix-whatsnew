# What a NixOS configuration says about its machine, to tell which updates matter to it.
{ lib, options }:
let
  valueOr =
    default: option:
    let
      value = builtins.tryEval (option.value or default);
    in
    if value.success then value.value else default;

  boot = options.boot or { };
  hardware = (valueOr { } (options.hardware.facter.report or { })).hardware or { };

  describeDevice =
    kind: device:
    lib.optional (lib.isAttrs device && device ? driver)
      "${kind}: ${lib.optionalString (device ? model) "${device.model}, "}driver ${device.driver}";
  # An option for each file system, whose values would be a whole submodule.
  mounts = lib.filterAttrs (_: mount: mount ? fsType) (valueOr { } (options.fileSystems or { }));
in
{
  devices = lib.unique (
    lib.concatLists (
      lib.mapAttrsToList (
        kind: devices: lib.concatMap (describeDevice kind) (lib.toList devices)
      ) hardware
    )
  );
  # Leaves out `availableKernelModules`, most of which are for hardware the machine may not have.
  kernelModules = lib.naturalSort (
    lib.unique (
      valueOr [ ] (boot.kernelModules or { }) ++ valueOr [ ] (boot.initrd.kernelModules or { })
    )
  );
  fileSystems = lib.mapAttrs (_: mount: mount.fsType) mounts;
  services = lib.attrNames (valueOr { } (options.systemd.services or { }));
}
