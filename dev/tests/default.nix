# Builds an old and a new generation from the files in `flake/`, and checks what
# `whatsnew` reports about them.
{
  inputs,
  lib,
  pkgs,
}:
let
  flake.outPath = toString ./flake;

  whatsnew = {
    enable = true;
    inherit flake;
    ignoredOptions = [ "environment.etc.ignored" ];
  };

  nixos =
    module:
    (import "${pkgs.path}/nixos/lib/eval-config.nix" {
      system = null;
      modules = [
        ../../modules/nixos.nix
        module
        {
          inherit whatsnew;
          nixpkgs.pkgs = pkgs;
          boot.isContainer = true;
          fileSystems."/cat" = {
            device = "/dev/cat";
            fsType = "ext4";
          };
          documentation.enable = false;
          system.stateVersion = lib.trivial.release;
        }
      ];
    }).config.system.build.toplevel;

  manifest = nixos ./flake/nixos/new.nix + "/whatsnew.json";

  home =
    module:
    (import "${inputs.home-manager}/modules" {
      inherit pkgs;
      configuration = {
        imports = [
          ../../modules/home-manager.nix
          module
        ];
        inherit whatsnew;
        home = {
          username = "cat";
          homeDirectory = "/home/cat";
          stateVersion = lib.trivial.release;
          enableNixpkgsReleaseCheck = false;
        };
        manual.manpages.enable = false;
      };
    }).activationPackage;

  devshell = import inputs.devshell { nixpkgs = pkgs; };

  shell = devshell.mkShell {
    imports = [ ../../modules/devshell.nix ];
    whatsnew.apply = {
      enable = true;
      target = "home-manager";
      script = ''
        ln -sfn "$1" "$XDG_STATE_HOME/home-manager/gcroots/current-home"
        message="activated with $# argument"
      '';
      epilogue = ''echo "$message"'';
    };
  };

  reportShell = devshell.mkShell {
    imports = [ ../../modules/devshell.nix ];
    whatsnew = {
      package = pkgs.writeShellScriptBin "whatsnew" ''echo "whatsnew $*"'';
      apply = {
        enable = true;
        target = "nixos";
        script = ''echo "activated"'';
      };
    };
  };

  # `present` lines start with the marker for the kind of change.
  expect =
    { present, absent }:
    ''
      cat output
      ${lib.concatMapStrings (text: ''
        grep -qF -- ${lib.escapeShellArg text} output || { echo ${lib.escapeShellArg "missing: ${text}"}; exit 1; }
      '') present}
      ${lib.concatMapStrings (text: ''
        ! grep -qF -- ${lib.escapeShellArg text} output || { echo ${lib.escapeShellArg "unexpected: ${text}"}; exit 1; }
      '') absent}
      touch $out
    '';
in
{
  nixos =
    pkgs.runCommand "whatsnew-nixos" { nativeBuildInputs = [ (pkgs.callPackage ../../package { }) ]; }
      ''
        whatsnew ${nixos ./flake/nixos/old.nix} ${nixos ./flake/nixos/new.nix} > output
        ${expect {
          present = [
            "+ figlet "
            "+ hello "
            "+ lolcat "
            "+ nginx "
            "~ networking.hostName  old → new"
            "~ environment.etc.note.source  note.txt → nixos/new.nix"
            "~ environment.etc.generated.source  <generated> changed"
            "+ services.nginx.enable  true"
            "~ cat.sound  meow → purr"
          ];
          absent = [
            "Flake inputs"
            "cowsay "
            "environment.etc.ignored"
            "environment.systemPackages"
            "services.openssh.settings"
            "users.motd"
            "whatsnew."
          ];
        }}
      '';

  modules-in-manifest =
    pkgs.runCommand "whatsnew-modules-in-manifest" { nativeBuildInputs = [ pkgs.jq ]; }
      ''
            check() { jq --exit-status "$1" ${manifest} > /dev/null || { echo "failed: $1"; exit 1; }; }
            check '.modules | contains(["services.nginx"]) and all(. != "services.openssh" and . != "dog")'
            check '.packages.nginx.modules == ["services.nginx"]'
            check '.packages.hello.modules == []'
            check '.moduleFiles | index("nixos/modules/services/web-servers/nginx/default.nix")'
            check '.moduleFiles | all(startswith("nixos/modules/"))'
        check '.machine.kernelModules | index("loop")'
        check '.machine.devices | index("usb_controller: Cat toy, driver btusb")'
        check '.machine.fileSystems["/cat"] == "ext4"'
        check '.machine.services | index("nginx")'
            touch $out
      '';

  home-manager-apply =
    pkgs.runCommand "whatsnew-home-manager-apply" { nativeBuildInputs = [ shell ]; }
      ''
        export HOME=$PWD XDG_STATE_HOME=$PWD/state
        gcroots=$XDG_STATE_HOME/home-manager/gcroots
        mkdir -p "$gcroots"
        ln -s ${home ./flake/home/old.nix} "$gcroots/current-home"

        ${shell}/bin/apply ${home ./flake/home/new.nix} > output
        test "$(tail -n1 output)" = "activated with 1 argument"

        ${expect {
          present = [
            "- hello "
            "~ programs.git.settings.user.name  Tom → Felix"
            ''~ home.file."cat.json".source  <cat.json> changed''
          ];
          absent = [
            # Only the version and store path of a package in it differ.
            "bowl.json"
            "home.packages"
            "whatsnew."
          ];
        }}
      '';

  apply-in-github-actions = pkgs.runCommand "whatsnew-apply-in-github-actions" { } ''
    export GITHUB_ACTIONS=true PRJ_ROOT=/flake
    ${reportShell}/bin/apply --base main > output
    diff output <(echo "whatsnew --flake /flake --base main")
    touch $out
  '';
}
