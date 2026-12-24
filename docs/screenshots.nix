# Runs `whatsnew` on the example manifests and draws what it printed.
{
  fira-code,
  noto-fonts-color-emoji,
  python3,
  resvg,
  runCommand,
  whatsnew,
}:
runCommand "whatsnew-screenshots"
  {
    nativeBuildInputs = [
      (python3.withPackages (python: [ python.rich ]))
      resvg
      whatsnew
    ];
    env = {
      EXAMPLE = "${./example}";
      FORCE_COLOR = "1";
      TTY_INTERACTIVE = "0";
    };
  }
  ''
    mkdir "$out"
    export HOME=$PWD

    draw() {
      python3 ${./screenshot.py} image.svg
      resvg --zoom 2 --skip-system-fonts \
        --use-fonts-dir ${fira-code}/share/fonts --use-fonts-dir ${noto-fonts-color-emoji}/share/fonts \
        image.svg "$out/$1.png"
    }

    export PATH=$EXAMPLE:$PATH
    whatsnew "$EXAMPLE"/home-manager/{old,new}.json | draw home-manager
    whatsnew "$EXAMPLE"/nixos/{old,new}.json | draw nixos
  ''
