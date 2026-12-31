> ⚠️ **100% vibecoded codebase**

# nix-whatsnew

Shows what changed in a NixOS or Home Manager configuration, after you apply it or in a pull request: flake inputs, package versions and the options you set, with links to changelogs and diffs.

![Changes in a Home Manager configuration, with summaries under the updates](docs/screenshots/home-manager.png)

<details>
<summary>NixOS example</summary>

![Changes in a NixOS configuration, with summaries of the nixpkgs and Tailscale updates](docs/screenshots/nixos.png)

</details>

The images show the output for the [example data](docs/example). In a pull request, the NixOS example [looks like this](docs/screenshots/github.md).

## How it works

The NixOS or Home Manager module saves a manifest, `whatsnew.json`, in every generation. `whatsnew` compares the manifests of two generations, so it doesn't evaluate or build either of them.

For a file from your flake, or one generated with `pkgs.writeText`, `pkgs.formats` or similar, the manifest has a hash of the contents. The report then only says that the contents changed. To see which settings of a generated file changed, define them as options.

The packages in a manifest are the installed ones, and those in the `package` option and the package lists of enabled modules, such as `services.nginx.package` or the plugins of nixvim. Package lists in options that your flake declares count too. Add what a wrapper hides with `whatsnew.packages`, or give the wrapper the version and `meta` of the package it runs.

## Setup

Add the input:

```nix
inputs.nix-whatsnew = {
  url = "github:mdarocha/nix-whatsnew";
  inputs.nixpkgs.follows = "nixpkgs";
};
```

### 1. Save the manifest

Import `nixosModules.default` in a NixOS configuration, or `homeModules.default` in a Home Manager one:

```nix
{ inputs, ... }:
{
  imports = [ inputs.nix-whatsnew.nixosModules.default ];

  whatsnew = {
    enable = true;
    flake = inputs.self;
  };
}
```

| Option                    | Description                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------- |
| `whatsnew.enable`         | Save a manifest in every generation.                                               |
| `whatsnew.flake`          | The flake of the configuration. Only options set in its files are saved.           |
| `whatsnew.packages`       | More packages to report, such as those that a wrapper hides.                       |
| `whatsnew.ignoredOptions` | Options to leave out, along with everything below them and the packages they hold. |
| `whatsnew.package`        | The `whatsnew` command, for use in your own scripts.                               |

> [!WARNING]
> The manifest contains the values of your options and is world-readable in the Nix store, like the rest of the configuration. Don't put secrets in options.

### 2. Show the changes

The [devshell](https://github.com/numtide/devshell) module adds an `apply` command, which activates the flake and then shows what changed:

```nix
devshells.default = {
  imports = [ inputs.nix-whatsnew.devshellModules.default ];

  whatsnew.apply = {
    enable = true;
    target = "nixos"; # or "home-manager"
  };
};
```

| Option                    | Description                                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------- |
| `whatsnew.apply.enable`   | Add the `apply` command.                                                                             |
| `whatsnew.apply.target`   | `"nixos"` or `"home-manager"`.                                                                       |
| `whatsnew.apply.script`   | Bash code that activates the flake. Runs `nixos-rebuild switch` or `home-manager switch` by default. |
| `whatsnew.apply.epilogue` | Bash code to run after the changes are shown. It can use variables set in `script`.                  |
| `whatsnew.apply.help`     | Description of `apply` in the devshell menu.                                                         |
| `whatsnew.package`        | The `whatsnew` command. The module also adds it to the shell.                                        |

`apply` compares with the running system on NixOS, so it also shows changes that were still waiting for a reboot.

### 3. Report on pull requests

In GitHub Actions, `apply` doesn't activate anything. It compares every configuration that has `whatsnew` enabled with the target branch and writes the report to the job summary. Each configuration that changed gets its own comment on the pull request, which later runs update. A comment is removed when its configuration doesn't change anymore. An updated flake input alone counts as a change when the version of something in the system differs. The configurations are only evaluated, so nothing is built.

```yaml
on: pull_request

permissions:
  contents: read
  pull-requests: write

jobs:
  whatsnew:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 2 # the merge commit and the target branch
      - uses: cachix/install-nix-action@v32
      - run: nix develop --command apply
        env:
          GITHUB_TOKEN: ${{ github.token }}
```

This uses the version of `whatsnew` in your `flake.lock`. Without the devshell module, run `nix run github:mdarocha/nix-whatsnew` instead.

To get [summaries](#summaries) too, set the variables of an auth broker.

Outside GitHub Actions, `whatsnew` without arguments compares your working tree with the last commit, or with `--base <revision>`.

### Without devshell

Compare any two generations that have a manifest:

```sh
nix run github:mdarocha/nix-whatsnew -- /run/current-system /nix/var/nix/profiles/system
```

Each can also be a `whatsnew.json` that you copied from a generation, for example from another machine. To [summarize](#summaries) flake inputs as well, `whatsnew` then needs the old store paths: save what `nix-store --query --requisites <generation>` prints, and pass the file with `--old-closure`.

`--html <file>` also saves the report as an unstyled HTML fragment, to embed in a page.

## Summaries

`whatsnew` can ask a model what the updates change for your systems, and shows the answer under each of them. The model reports what you have to do, security fixes, breaking changes and what you will notice, and leaves out the rest.

It uses the SDK of [omp](https://github.com/can1357/oh-my-pi), which is included (about 170 MB), so the `omp` command doesn't have to be installed. It needs a login from one of these:

| Source               | How to provide it                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| omp's home directory | Log in with omp once. `whatsnew` reads the login and settings from `~/.omp/agent`, or from `PI_CODING_AGENT_DIR` if set. |
| An omp auth broker   | Set `OMP_AUTH_BROKER_URL` and `OMP_AUTH_BROKER_TOKEN`. Useful in CI, where there is no omp directory.                    |

Without either, the report has no summaries. `--no-summary` turns them off.

The model is Claude Sonnet 5.6 with medium effort, or the one set for omp's `default` role if your provider doesn't have it. Smaller models are much cheaper, but warned about more that doesn't matter to the system. To use another one, set `WHATSNEW_MODEL` to anything omp accepts, such as `anthropic/claude-haiku-5-5:medium`.

### What the model reads

For every update, `whatsnew` uses the first of these that says something:

1. Release notes: the releases on GitHub, GitLab or Forgejo between the two versions, or the changelog file or page that the package names. Some projects have their own rule, such as the kernel, GNU and SQLite.
2. The commits and the diff between the two versions.
3. Debian's copy of the changelog, or the whole changelog page when the part about the update can't be found.

For flake inputs, it's the release notes, the commits and the diff together. A later commit can undo what an earlier message says, so the model has to check messages against the diff. For nixpkgs, that means the new entries in its release notes, the changes to the modules you use, and the updates of important libraries such as OpenSSL.

The model also gets, to tell what matters to you:

- the names of the enabled modules and of the options you set, and the values of options that the text about an update mentions
- the module that runs each package, what needs each version of it, so it can tell when an old version stays in use, and which libraries it is built with
- the devices of the machine with their drivers, its kernel modules, file systems and systemd services
- the vulnerabilities that the release notes or Alpine Linux list as fixed between the versions, with descriptions from [OSV](https://osv.dev)
- on pull requests, the changed options with their values, to sum up at the top of the comment what they do together

At first it sees a few thousand characters about each package, and up to 28,000 about each flake input. It then has two tools to check whether something applies: one searches the full text about an update, the other searches all of the above, with the values of every option set in your flake, cut to 100 characters.

The model has to quote the text for every line it writes. When a quote isn't there, it can correct the line once, and otherwise the line is dropped.

> [!IMPORTANT]
> What the model reads and finds is sent to its provider, including the values of options. Changelogs and commits are untrusted text, so the model can only search what `whatsnew` already loaded. It can't run anything, read files or open addresses.

`whatsnew` reads GitHub with the token in `GITHUB_TOKEN` or `GH_TOKEN`, or else that of the `gh` command. Without a token, GitHub only answers 60 requests an hour.

On pull requests, nothing is built, so the versions are those of everything needed to build the system.

## Development

`nix develop` opens a shell with the tools and Git hooks. `nix flake check` runs the linters and the unit tests, and builds NixOS and Home Manager generations from [`dev/tests`](dev/tests) and compares them. `update-screenshots` redraws the images above.

The inputs used only for development are in [`dev/flake.nix`](dev/flake.nix), so they don't end up in your lock file.

## License

[MIT](LICENSE)
