## 📋 What changes

> [!NOTE]
> - Home Assistant now starts and its web interface is reachable on TCP port 8123 through the firewall.
> - New users can no longer sign up on Forgejo, so accounts must be created by an administrator.
> - Nginx now reaches Forgejo through a Unix socket instead of localhost port 3000.
> - The system time zone changes to Warsaw, which shifts local times in logs and scheduled jobs.

<details>
<summary><b>Flake inputs</b> (1)</summary>

|  | Name | Version | Details |
| - | - | - | - |
| 〰️ | [nixpkgs](https://github.com/NixOS/nixpkgs) | `9166c1c (2026-12-03) → 1e69be9 (2026-12-17)` | [changes](https://github.com/NixOS/nixpkgs/compare/9166c1c574e359658c018c4a8a852ded7e553a18...1e69be93f90631933f1b6cb823bc985c152d2575) |

</details>

### Packages (6)

〰️ **[forgejo](https://forgejo.org)** `17.0.2 → 17.0.3` · [changelog](https://codeberg.org/forgejo/forgejo/releases/tag/v17.0.3) · [changes](https://codeberg.org/forgejo/forgejo/compare/v17.0.2...v17.0.3)

> [!WARNING]
> - **Action needed:** If you use reverse-proxy authentication, list your proxy's IP or CIDR in `REVERSE_PROXY_TRUSTED_PROXIES`, or logins through it may fail.
> - **Security:** The bundled golang.org/x/crypto library gets a security fix, and it no longer accepts `ssh-dss` SSH keys.

〰️ **[immich](https://immich.app/)** `3.4.2 → 3.4.3` · [changelog](https://github.com/immich-app/immich/releases/tag/v3.4.3) · [changes](https://github.com/immich-app/immich/compare/v3.4.2...v3.4.3)

> [!IMPORTANT]
> - **Security:** A critical remote code execution flaw in exiftool triggered by file uploads is fixed, so update promptly.

〰️ **[linux](https://www.kernel.org/)** `6.18.66 → 6.18.68`

> [!IMPORTANT]
> - **Security:** A buffer overflow reachable from userspace through keyctl public-key operations is fixed.
> - **Security:** An overflow in keyctl signature verification of asymmetric keys is fixed.
> - Data loss in programs using MADV\_FREE is fixed.

〰️ **[nginx](https://nginx.org)** `1.30.8 → 1.30.9`

> [!IMPORTANT]
> - **Security:** Fixes several security vulnerabilities, including memory corruption and a memory disclosure flaw, so update nginx.

〰️ **[tailscale](https://tailscale.com)** `1.104.7 → 1.106.5` · [changelog](https://tailscale.com/changelog#client)

> [!IMPORTANT]
> - **Security:** Fixes a flaw that let the node route traffic as a connector without checking Tailnet Lock signatures.

<details>
<summary>1 more</summary>

|  | Name | Version | Details |
| - | - | - | - |
| ➕ | [homeassistant](https://home-assistant.io/) | `2026.12.2` | [changelog](https://github.com/home-assistant/core/releases/tag/2026.12.2) · Open source home automation that puts local control and privacy first |

</details>

<details>
<summary><b>Options</b> (5)</summary>

- 〰️ `networking.firewall.allowedTCPPorts`
  ```diff
  + 8123
  ```
- 〰️ `services.nginx.virtualHosts."git.example.org".locations."/".proxyPass`
  ```diff
  - http://localhost:3000
  + http://unix:/run/forgejo/forgejo.sock
  ```

|  | Option | Value |
| - | - | - |
| 〰️ | `services.forgejo.settings.service.DISABLE_REGISTRATION` | `false → true` |
| ➕ | `services.home-assistant.enable` | `true` |
| 〰️ | `time.timeZone` | `Europe/London → Europe/Warsaw` |

</details>
