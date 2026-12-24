"""Reports to the pull request and the job summary when running in GitHub Actions."""

import json
import os
import urllib.error
import urllib.request
from pathlib import Path

COMMENT_MARKER = "<!-- whatsnew -->"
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
        return json.load(response)


def find_comment(pull_request):
    page = 1
    while comments := request("GET", f"issues/{pull_request}/comments?per_page={COMMENTS_PER_PAGE}&page={page}"):
        for comment in comments:
            if comment["body"].startswith(COMMENT_MARKER):
                return comment["id"]
        page += 1
    return None


def pull_request_number():
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    return event.get("pull_request", {}).get("number")


def post_comment(pull_request, markdown):
    body = f"{COMMENT_MARKER}\n{markdown}"
    if len(body) > MAX_COMMENT_LENGTH:
        run = "{GITHUB_SERVER_URL}/{GITHUB_REPOSITORY}/actions/runs/{GITHUB_RUN_ID}".format_map(os.environ)
        title = markdown.partition("\n")[0]
        body = (
            f"{COMMENT_MARKER}\n{title}\n\nThe report is too long for a comment. Read it in the [job summary]({run}).\n"
        )

    if comment := find_comment(pull_request):
        request("PATCH", f"issues/comments/{comment}", {"body": body})
    else:
        request("POST", f"issues/{pull_request}/comments", {"body": body})


def publish(markdown):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
        summary.write(markdown)

    pull_request = pull_request_number()
    if not pull_request:
        return
    if not os.environ.get("GITHUB_TOKEN"):
        warn("Set GITHUB_TOKEN to get the report as a comment on the pull request.")
        return

    try:
        post_comment(pull_request, markdown)
    except urllib.error.URLError as error:
        # Pull requests from forks get a token that can't write.
        warn(f"Could not comment on the pull request: {error}")
