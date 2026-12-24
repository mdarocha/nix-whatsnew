import json
import re

MANIFEST_NAME = "whatsnew.json"

# Rebuilds move store paths and versions without changing the configuration.
STORE_PATH = re.compile(r"/nix/store/[0-9a-z]{32}-([^/\s\"'\\:]+?)(?:-\d[^/\s\"'\\:]*)?(?=[/\s\"'\\:]|$)")


def load_manifest(path):
    """Reads the manifest of a generation, or returns None when it has none.

    An empty file counts as none, so shell scripts can pass on a failed read.
    """
    if path.is_dir():
        path = path / MANIFEST_NAME
    if not path.exists():
        return None

    text = path.read_text()
    return parse_manifest(text) if text else None


def parse_manifest(text):
    return json.loads(STORE_PATH.sub(r"<\1>", text))
