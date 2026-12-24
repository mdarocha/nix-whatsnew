{
  lib,
  callPackage,
  gitMinimal,
  python3Packages,
}:

python3Packages.buildPythonApplication {
  pname = "whatsnew";
  inherit ((lib.importTOML ./pyproject.toml).project) version;
  pyproject = true;

  src = lib.fileset.toSource {
    root = ./.;
    fileset = lib.fileset.unions [
      ./pyproject.toml
      ./tests
      ./whatsnew
    ];
  };

  build-system = [ python3Packages.setuptools ];
  dependencies = [ python3Packages.rich ];
  nativeCheckInputs = [
    gitMinimal
    python3Packages.pytestCheckHook
  ];

  makeWrapperArgs = [
    "--set-default"
    "WHATSNEW_SUMMARIZER"
    (lib.getExe (callPackage ./summarizer { }))
  ];

  meta = {
    description = "Shows what changed between two Nix generations";
    homepage = "https://github.com/mdarocha/nix-whatsnew";
    license = lib.licenses.mit;
    mainProgram = "whatsnew";
  };
}
