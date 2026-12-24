# Bundles the parts of omp's SDK that `whatsnew` uses into one script.
{
  lib,
  stdenv,
  bun,
  importNpmLock,
  makeBinaryWrapper,
  nodejs,
}:
let
  packageLock = lib.importJSON ./package-lock.json;

  natives = "node_modules/@oh-my-pi/pi-natives-";
  nativePlatform = "${stdenv.hostPlatform.node.platform}-${stdenv.hostPlatform.node.arch}";
in
stdenv.mkDerivation (finalAttrs: {
  pname = "whatsnew-summarizer";
  inherit (packageLock) version;

  src = lib.fileset.toSource {
    root = ./.;
    fileset = lib.fileset.unions [
      ./package-lock.json
      ./package.json
      ./src
      ./tsconfig.json
    ];
  };

  npmDeps = importNpmLock {
    npmRoot = finalAttrs.src;
    # 170 MB for every platform.
    packageLock = packageLock // {
      packages = lib.filterAttrs (
        path: _: !lib.hasPrefix natives path || path == natives + nativePlatform
      ) packageLock.packages;
    };
  };
  npmFlags = [ "--ignore-scripts" ];

  nativeBuildInputs = [
    bun
    importNpmLock.npmConfigHook
    makeBinaryWrapper
    nodejs
  ];

  buildPhase = ''
    runHook preBuild
    npm run build
    # omp looks for the library in this directory, next to that of the script.
    install -D --mode=644 ${natives}${nativePlatform}/*.node --target-directory=native
    runHook postBuild
  '';

  doCheck = true;
  checkPhase = ''
    runHook preCheck
    export HOME=$TMPDIR
    npm run check
    SUMMARIZER=$PWD/dist/main.js npm run test
    runHook postCheck
  '';

  installPhase = ''
    runHook preInstall
    mkdir -p "$out/share/whatsnew-summarizer"
    cp -r dist native "$out/share/whatsnew-summarizer"
    makeWrapper ${lib.getExe bun} "$out/bin/whatsnew-summarizer" \
      --add-flags "$out/share/whatsnew-summarizer/dist/main.js"
    runHook postInstall
  '';

  meta = {
    description = "Summarizes package updates with the model omp uses";
    license = lib.licenses.mit;
    mainProgram = "whatsnew-summarizer";
  };
})
