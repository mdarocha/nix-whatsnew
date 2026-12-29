# Returns the definitions of every option set inside the flake by name, and the files that declare these options.
{
  lib,
  root,
  isInFlake,
  tree,
}:
let
  inherit (lib)
    concatLists
    concatMap
    isAttrs
    isDerivation
    isFunction
    isList
    isOption
    isString
    mapAttrs
    mapAttrsToList
    ;

  # The flake's own store path changes with every commit.
  stripRoot = builtins.replaceStrings [ root ] [ "" ];

  shortHash =
    path: builtins.substring (builtins.stringLength "${builtins.storeDir}/") 8 (toString path);

  # Rebuilds move store paths and versions without changing the configuration.
  stripStorePaths =
    text:
    lib.concatMapStrings (
      part: if isList part then "<${(builtins.parseDrvName (lib.head part)).name}>" else part
    ) (builtins.split "${builtins.storeDir}/[0-9a-z]{32}-([^/[:space:]\"'\\:]+)" text);

  # `writeText` and its variants keep the contents in `text`, and the generators
  # of `pkgs.formats` in `value`. Others are only known once they're built.
  serializeDerivation =
    derivation:
    let
      name = "<${lib.getName derivation}>";
      # Wrappers such as `nodejs` warn when their `drvAttrs` are read.
      contents =
        if derivation ? text || derivation ? value then
          derivation.drvAttrs.text or derivation.drvAttrs.value or null
        else
          null;
      hash = builtins.hashString "sha256" (stripStorePaths (builtins.toJSON contents));
    in
    if contents == null then name else "${name} (${builtins.substring 0 8 hash})";

  serialize =
    value:
    if isDerivation value then
      serializeDerivation value
    else if isFunction value then
      "<function>"
    else if builtins.isPath value && isInFlake value then
      "${stripRoot (toString value)} (${shortHash "${value}"})"
    else if isString value || builtins.isPath value || value ? outPath then
      stripRoot (toString value)
    else if isAttrs value then
      mapAttrs (_: serialize) value
    else if isList value then
      map serialize value
    else
      value;

  # Drops disabled `mkIf`s and unwraps `mkMerge`, `mkOverride` and `mkOrder`.
  discharge =
    value:
    {
      "if" = lib.optionals value.condition (discharge value.content);
      merge = concatMap discharge value.contents;
      override = discharge value.content;
      order = discharge value.content;
    }
    .${value._type or ""} or [ value ];

  flatten =
    path: value:
    lib.optionals (!tree.isIgnored path) (
      concatMap (
        content:
        if isAttrs content && !isDerivation content && !(content ? outPath) then
          concatLists (mapAttrsToList (name: flatten (path ++ [ name ])) content)
        else
          [
            {
              name = lib.showOption path;
              value = serialize content;
            }
          ]
      ) (discharge value)
    );

  definitionsInFlake =
    option:
    let
      # Throws when the option falls back to one that has no value.
      definitions = builtins.tryEval option.definitionsWithLocations;
      mayBeInFlake = tree.isSet option || lib.any isInFlake option.declarations;
    in
    lib.optionals (mayBeInFlake && definitions.success) (
      lib.filter (definition: isInFlake definition.file) definitions.value
    );

  serializeOption =
    path: option: definitions:
    if option ? valueMeta.configuration then
      collect path option.valueMeta.configuration.options
    else
      concatMap (definition: flatten path definition.value) definitions;

  # Finds the options first and reads their values later, because the values in
  # a disabled module may not evaluate.
  find =
    path: node:
    if isOption node then
      let
        definitions = definitionsInFlake node;
      in
      lib.optional (definitions != [ ]) {
        inherit path;
        files = node.declarations;
        value = serializeOption path node definitions;
      }
    else
      let
        found = concatLists (mapAttrsToList (name: find (path ++ [ name ])) (tree.children path node));
      in
      # Options of disabled modules have no effect.
      if found != [ ] && tree.isDisabled node then
        lib.filter (option: option.path == path ++ [ "enable" ]) found
      else
        found;

  collect = path: node: concatMap (option: option.value) (find path node);
in
options: {
  definitions = mapAttrs (_: map (definition: definition.value)) (
    lib.groupBy (definition: definition.name) (collect [ ] options)
  );
  files = concatMap (option: option.files) (find [ ] options);
}
