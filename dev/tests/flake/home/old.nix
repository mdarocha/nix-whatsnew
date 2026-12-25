{ pkgs, ... }:
let
  json = pkgs.formats.json { };
in
{
  home = {
    packages = [ pkgs.hello ];
    file = {
      "cat.json".source = json.generate "cat.json" { sound = "meow"; };
      "bowl.json".source = json.generate "bowl.json" { path = pkgs.writeText "bowl-1.0" "old"; };
    };
  };
  programs.git = {
    enable = true;
    settings.user.name = "Tom";
  };
}
