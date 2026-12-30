{ lib, pkgs, ... }:
{
  imports = [ ./cat.nix ];

  cat = {
    sound = "purr";
    toys = [
      # Like `nodejs`, which warns when its `drvAttrs` are read.
      (pkgs.figlet // { drvAttrs = throw "drvAttrs read"; })
      { plugin = pkgs.lolcat; }
    ];
  };
  networking.hostName = "new";
  environment = {
    etc = {
      note.source = ./new.nix;
      generated.source = pkgs.writeText "generated" "new";
      ignored.text = "new";
    };
    systemPackages = [ pkgs.hello ];
  };
  services = {
    nginx.enable = true;
    # Has no effect while the service is disabled.
    openssh.settings.PermitRootLogin = "no";
  };
  boot.kernelModules = [ "loop" ];
  hardware.facter.report = {
    version = 1;
    hardware.usb_controller = [
      {
        model = "Cat toy";
        driver = "btusb";
      }
    ];
  };
  users.motd = lib.mkIf false "still never shown";
}
