{ pkgs, ... }:
{
  home.packages = [ pkgs.hello ];
  programs.git = {
    enable = true;
    settings.user.name = "Tom";
  };
}
