## 📋 What's new

> Text in this style is written by an AI model from changelogs and version changes. It can be wrong.

#### Flake inputs (1)

🟡 **[nixpkgs](https://github.com/NixOS/nixpkgs)** `9166c1c (2026-12-03) → 1e69be9 (2026-12-17)` · [changes](https://github.com/NixOS/nixpkgs/compare/9166c1c574e359658c018c4a8a852ded7e553a18...1e69be93f90631933f1b6cb823bc985c152d2575)

> - `lib.getExe` now needs `meta.mainProgram`, instead of falling back to the package name.
> - SQLite updates to 3.54.1 and Mesa to 26.3.2.

#### Packages (6)

🟡 **[tailscale](https://tailscale.com)** `1.104.7 → 1.106.5` · [changelog](https://tailscale.com/changelog#client)

> - WireGuard handshakes between peers on 1.106 or later include ML-KEM-768, against post-quantum attacks.
> - Fixes a node routing connector traffic without enforcing Tailnet Lock signing checks.
> - Fixes client logs that could stop uploading after a network outage.

<details>
<summary>5 more</summary>

|  | Name | Version | Details |
| - | - | - | - |
| 🟡 | [forgejo](https://forgejo.org) | `17.0.2 → 17.0.3` | [changelog](https://codeberg.org/forgejo/forgejo/releases/tag/v17.0.3) · [changes](https://codeberg.org/forgejo/forgejo/compare/v17.0.2...v17.0.3) |
| 🟢 | [homeassistant](https://home-assistant.io/) | `2026.12.2` | [changelog](https://github.com/home-assistant/core/releases/tag/2026.12.2) · Open source home automation that puts local control and privacy first |
| 🟡 | [immich](https://immich.app/) | `3.4.2 → 3.4.3` | [changelog](https://github.com/immich-app/immich/releases/tag/v3.4.3) · [changes](https://github.com/immich-app/immich/compare/v3.4.2...v3.4.3) |
| 🟡 | [linux](https://www.kernel.org/) | `6.18.66 → 6.18.68` | [homepage](https://www.kernel.org/) |
| 🟡 | [nginx](https://nginx.org) | `1.30.8 → 1.30.9` | [homepage](https://nginx.org) |

</details>

<details>
<summary><b>Options</b> (5)</summary>

- 🟡 `networking.firewall.allowedTCPPorts`
  ```diff
  + 8123
  ```
- 🟡 `services.forgejo.settings.service.DISABLE_REGISTRATION` `false → true`
- 🟢 `services.home-assistant.enable` `true`
- 🟡 `services.nginx.virtualHosts."git.example.org".locations."/".proxyPass`
  ```diff
  - http://localhost:3000
  + http://unix:/run/forgejo/forgejo.sock
  ```
- 🟡 `time.timeZone` `Europe/London → Europe/Warsaw`

</details>
