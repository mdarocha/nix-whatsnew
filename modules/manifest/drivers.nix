# The kernel modules and file systems that a NixOS configuration is known to use, to tell which changes of the
# kernel matter. Leaves out `availableKernelModules`, most of which are for hardware the machine may not have.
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
  devices = lib.filter lib.isAttrs (lib.concatMap lib.toList (lib.attrValues hardware));
in
lib.naturalSort (
  lib.unique (
    valueOr [ ] (boot.kernelModules or { })
    ++ valueOr [ ] (boot.initrd.kernelModules or { })
    ++ lib.attrNames (
      lib.filterAttrs (_: isUsed: isUsed) (valueOr { } (boot.supportedFilesystems or { }))
    )
    ++ lib.concatMap (device: device.driver_modules or [ ]) devices
  )
)
