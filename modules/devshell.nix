{ config, lib, ... }:
let
  inherit (lib) mkOption types;
  cfg = config.whatsnew;

  targets = {
    nixos = {
      # The running system, so changes still waiting for a reboot are shown too.
      old = "$(readlink -f /run/current-system)";
      new = "/nix/var/nix/profiles/system";
      script = ''sudo nixos-rebuild switch --flake "$PRJ_ROOT" "$@"'';
    };
    home-manager = rec {
      old = "\${XDG_STATE_HOME:-$HOME/.local/state}/home-manager/gcroots/current-home";
      new = old;
      script = ''home-manager switch --flake "$PRJ_ROOT" "$@"'';
    };
  };

  target = targets.${cfg.apply.target};
in
{
  imports = [ ./package.nix ];

  options.whatsnew.apply = {
    enable = lib.mkEnableOption "the `apply` command, which activates the flake and shows what changed. In GitHub Actions, it only reports what changed";

    target = mkOption {
      type = types.enum (lib.attrNames targets);
      description = "What `apply` activates.";
    };

    help = mkOption {
      type = types.str;
      default = "Activate this flake on this machine and show what changed";
      description = "Description of `apply` in the devshell menu.";
    };

    script = mkOption {
      type = types.lines;
      default = target.script;
      defaultText = lib.literalMD "`nixos-rebuild switch` or `home-manager switch`, depending on `target`";
      description = "Bash code that activates the flake. It receives the arguments of `apply`.";
    };

    epilogue = mkOption {
      type = types.lines;
      default = "";
      example = ''echo "Reboot to apply the changes."'';
      description = "Bash code to run after showing the changes. Variables set in `script` are available.";
    };
  };

  config = {
    devshell.packages = [ cfg.package ];

    commands = lib.optional cfg.apply.enable {
      name = "apply";
      inherit (cfg.apply) help;
      command = ''
        # A runner has nothing to activate, and may run the code of a pull request.
        if [ "''${GITHUB_ACTIONS:-}" = true ]; then
          exec ${lib.getExe cfg.package} --flake "$PRJ_ROOT" "$@"
        fi

        # Read up front, since the script may garbage-collect the old generation.
        whatsnew_old="$(cat "${target.old}/whatsnew.json" 2>/dev/null || true)"
        whatsnew_old_closure="$(nix-store --query --requisites "${target.old}" 2>/dev/null || true)"

        ${cfg.apply.script}

        # The configuration is already active, so a failure here is not a failed apply.
        ${lib.getExe cfg.package} --old-closure <(printf '%s' "$whatsnew_old_closure") \
          <(printf '%s' "$whatsnew_old") "${target.new}" ||
          echo "warning: failed to show what changed" >&2

        ${cfg.apply.epilogue}
      '';
    };
  };
}
