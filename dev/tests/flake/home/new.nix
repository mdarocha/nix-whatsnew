{ pkgs, ... }:
let
  json = pkgs.formats.json { };
in
{
  home.file = {
    "cat.json".source = json.generate "cat.json" { sound = "purr"; };
    "bowl.json".source = json.generate "bowl.json" { path = pkgs.writeText "bowl-2.0" "new"; };
  };
  programs.git = {
    enable = true;
    settings.user.name = "Felix";
  };
}
