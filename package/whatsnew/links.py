import re

NIXPKGS = "https://github.com/NixOS/nixpkgs"
NIXPKGS_TARBALL = re.compile(r"https://(releases|channels)\.nixos\.org/.*/nixexprs\.tar\.\w+")

FORGE = re.compile(r"https://(github\.com|codeberg\.org|gitlab\.[^/]+)/")
TAGGED_URL = re.compile(
    rf"(?P<repository>{FORGE.pattern}[^/]+(?:/[^/]+)+?)(?:/-)?"
    r"/(?:releases/tag|releases|blob|raw)/(?:refs/tags/)?(?P<tag>[^/]+)(?:/.*)?"
)

FORGE_HOSTS = {"github": "github.com", "gitlab": "gitlab.com"}


def input_repository(locked):
    """Returns the web address of a locked flake input, or None when it's unknown."""
    if host := FORGE_HOSTS.get(locked["type"]):
        return f"https://{locked.get('host', host)}/{locked['owner']}/{locked['repo']}"

    url = locked.get("url", "")
    if NIXPKGS_TARBALL.fullmatch(url):
        return NIXPKGS
    return url.removesuffix(".git") if FORGE.match(url) else None


def compare_url(repository, old, new):
    if not repository or not old or not new or old == new or not FORGE.match(repository):
        return None

    base = repository.rstrip("/").removesuffix(".git")
    separator = "/-/compare" if base.startswith("https://gitlab.") else "/compare"
    return f"{base}{separator}/{old.removeprefix('refs/tags/')}...{new.removeprefix('refs/tags/')}"


def input_links(old, new):
    repository = input_repository(new or old)
    if old and new and (url := compare_url(repository, old.get("rev"), new.get("rev"))):
        return [("changes", url)]
    return [("repository", repository)] if repository else []


def package_links(old, new):
    package = new or old
    links = [("changelog", package["changelog"])] if package["changelog"] else []

    if old and new:
        url = compare_url(new["repository"], old["rev"], new["rev"])
        tags = [TAGGED_URL.fullmatch(side["changelog"] or "") for side in (old, new)]
        if not url and all(tags):
            url = compare_url(tags[1]["repository"], tags[0]["tag"], tags[1]["tag"])
        if url:
            links.append(("changes", url))

    if not links and package["homepage"]:
        links.append(("homepage", package["homepage"]))

    return links
