{
  lib,
  coreutils,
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
  nativeCheckInputs = [ python3Packages.pytestCheckHook ];

  # `timeout` limits how long omp runs.
  makeWrapperArgs = [
    "--suffix"
    "PATH"
    ":"
    (lib.makeBinPath [ coreutils ])
  ];

  meta = {
    description = "Shows what changed between two Nix generations";
    homepage = "https://github.com/mdarocha/nix-whatsnew";
    license = lib.licenses.mit;
    mainProgram = "whatsnew";
  };
}
