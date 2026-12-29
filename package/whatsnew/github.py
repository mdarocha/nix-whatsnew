"""Reports to the pull request and the job summary when running in GitHub Actions."""

import json
import os
import re
import urllib.request
from pathlib import Path
from urllib.parse import quote

COMMENT_MARKER = re.compile(r"<!-- whatsnew(?:: (?P<name>.*?))? -->")
MAX_COMMENT_LENGTH = 65536
COMMENTS_PER_PAGE = 100
REQUEST_TIMEOUT_SECONDS = 30


def is_github_actions():
    return os.environ.get("GITHUB_ACTIONS") == "true"


def warn(message):
    print(f"::warning title=whatsnew::{message}")


def request(method, path, body=None):
    call = urllib.request.Request(
        f"{os.environ['GITHUB_API_URL']}/repos/{os.environ['GITHUB_REPOSITORY']}/{path}",
        method=method,
        data=json.dumps(body).encode() if body else None,
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}",
            "Content-Type": "application/json",
        },
    )
    with urllib.request.urlopen(call, timeout=REQUEST_TIMEOUT_SECONDS) as response:
        content = response.read()
        return json.loads(content) if content else None


def find_comments(pull_request):
    """Returns the ids of the earlier reports by configuration. The key is None for one about all of them."""
    found = {}
    page = 1
    while comments := request("GET", f"issues/{pull_request}/comments?per_page={COMMENTS_PER_PAGE}&page={page}"):
        for comment in comments:
            if marker := COMMENT_MARKER.match(comment["body"]):
                found[marker["name"]] = comment["id"]
        page += 1
    return found


def pull_request_number():
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    return event.get("pull_request", {}).get("number")


def comment_body(name, markdown):
    body = f"<!-- whatsnew: {name} -->\n{markdown}"
    if len(body) <= MAX_COMMENT_LENGTH:
        return body

    run = "{GITHUB_SERVER_URL}/{GITHUB_REPOSITORY}/actions/runs/{GITHUB_RUN_ID}".format_map(os.environ)
    # The title and what the model says about the whole.
    start = markdown.partition("\n### ")[0].partition("\n<details>")[0]
    return (
        f"<!-- whatsnew: {name} -->\n{start}\n\n"
        f"The report is too long for a comment. Read it in the [job summary]({run}).\n"
    )


def update_comments(pull_request, pages):
    """Keeps one comment for every configuration that changed, and removes the others."""
    outdated = find_comments(pull_request)
    for name, markdown in pages.items():
        # Quoted, so that a name can't end the marker.
        key = quote(name or "", safe="@ ")
        body = {"body": comment_body(key, markdown)}
        if comment := outdated.pop(key, None):
            request("PATCH", f"issues/comments/{comment}", body)
        else:
            request("POST", f"issues/{pull_request}/comments", body)

    for comment in outdated.values():
        request("DELETE", f"issues/comments/{comment}")


def publish(pages):
    """Takes the reports on the configurations that changed, by name."""
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
        summary.write("\n".join(pages.values()) or "No configuration changed.\n")

    pull_request = pull_request_number()
    if not pull_request:
        return
    if not os.environ.get("GITHUB_TOKEN"):
        warn("Set GITHUB_TOKEN to get the report as comments on the pull request.")
        return

    try:
        update_comments(pull_request, pages)
    except OSError as error:
        # Pull requests from forks get a token that can't write.
        warn(f"Could not comment on the pull request: {error}")
