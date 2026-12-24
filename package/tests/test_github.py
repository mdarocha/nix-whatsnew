import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from time import sleep

import pytest

from whatsnew.github import COMMENT_MARKER, MAX_COMMENT_LENGTH

OPTIONS = ({"options": {"cat.sound": ["meow"]}}, {"options": {"cat.sound": ["purr"]}})


class FakeGitHub(BaseHTTPRequestHandler):
    def respond(self):
        sleep(self.server.delay)
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length)) if length else None
        page = "page=1" in self.path
        answer = self.server.comments if self.command == "GET" and page else []
        if self.command != "GET":
            self.server.writes.append((self.command, self.path, body["body"]))

        self.send_response(self.server.status)
        self.end_headers()
        self.wfile.write(json.dumps(answer).encode())

    do_GET = do_PATCH = do_POST = respond

    def log_message(self, *_):
        pass


@pytest.fixture
def github(tmp_path, monkeypatch):
    server = HTTPServer(("127.0.0.1", 0), FakeGitHub)
    server.comments, server.writes, server.status, server.delay = [], [], 200, 0
    server.summary = tmp_path / "summary.md"
    server.event = tmp_path / "event.json"
    server.event.write_text('{"pull_request": {"number": 7}}')
    Thread(target=server.serve_forever, daemon=True).start()

    variables = {
        "GITHUB_ACTIONS": "true",
        "GITHUB_API_URL": f"http://127.0.0.1:{server.server_port}",
        "GITHUB_EVENT_PATH": server.event,
        "GITHUB_REPOSITORY": "octo/cat",
        "GITHUB_RUN_ID": "42",
        "GITHUB_SERVER_URL": "https://github.com",
        "GITHUB_STEP_SUMMARY": server.summary,
        "GITHUB_TOKEN": "secret",
    }
    for name, value in variables.items():
        monkeypatch.setenv(name, str(value))

    yield server
    server.shutdown()
    server.server_close()


def test_new_comment_and_job_summary(github, whatsnew):
    whatsnew(*OPTIONS)
    assert "`meow → purr`" in github.summary.read_text()
    assert github.writes == [
        ("POST", "/repos/octo/cat/issues/7/comments", f"{COMMENT_MARKER}\n{github.summary.read_text()}")
    ]


def test_earlier_comment_is_updated(github, whatsnew):
    github.comments = [{"id": 1, "body": "Nice!"}, {"id": 2, "body": f"{COMMENT_MARKER}\nold"}]
    whatsnew(*OPTIONS)
    assert [write[:2] for write in github.writes] == [("PATCH", "/repos/octo/cat/issues/comments/2")]


def test_long_report_links_to_the_job_summary(github, whatsnew):
    whatsnew({}, {"options": {f"cat.number{index}": ["x" * 80] for index in range(1000)}})
    [(_, _, body)] = github.writes
    assert len(github.summary.read_text()) > MAX_COMMENT_LENGTH
    assert "[job summary](https://github.com/octo/cat/actions/runs/42)" in body


def test_push_only_gets_the_job_summary(github, whatsnew):
    github.event.write_text("{}")
    whatsnew(*OPTIONS)
    assert github.summary.exists()
    assert not github.writes


def test_read_only_token_is_a_warning(github, whatsnew):
    github.status = 403
    assert "::warning title=whatsnew::Could not comment" in whatsnew(*OPTIONS)
    assert github.summary.exists()


def test_unresponsive_api_is_a_warning(github, whatsnew, monkeypatch):
    monkeypatch.setattr("whatsnew.github.REQUEST_TIMEOUT_SECONDS", 0.1)
    github.delay = 0.3
    assert "::warning title=whatsnew::Could not comment" in whatsnew(*OPTIONS)


def test_nothing_is_published_elsewhere(github, whatsnew, monkeypatch):
    monkeypatch.delenv("GITHUB_ACTIONS")
    whatsnew(*OPTIONS)
    assert not github.summary.exists()
    assert not github.writes
