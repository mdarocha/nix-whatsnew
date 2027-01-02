import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from time import sleep

import pytest
from conftest import make_input, make_package

from whatsnew import github as reporter
from whatsnew.github import MAX_COMMENT_LENGTH

OPTIONS = ({"options": {"cat.sound": ["meow"]}}, {"options": {"cat.sound": ["purr"]}})


class FakeGitHub(BaseHTTPRequestHandler):
    def respond(self):
        sleep(self.server.delay)
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length)) if length else None
        is_first_page = self.path.endswith("&page=1")
        answer = self.server.comments if self.command == "GET" and is_first_page else []
        if self.command != "GET":
            self.server.writes.append((self.command, self.path, body and body["body"]))

        self.send_response(204 if self.command == "DELETE" else self.server.status)
        self.end_headers()
        if self.command != "DELETE":
            self.wfile.write(json.dumps(answer).encode())

    do_DELETE = do_GET = do_PATCH = do_POST = respond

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
        ("POST", "/repos/octo/cat/issues/7/comments", f"<!-- whatsnew:  -->\n{github.summary.read_text()}")
    ]


def test_every_configuration_has_its_comment(github):
    github.comments = [
        {"id": 1, "body": "Nice!"},
        {"id": 2, "body": "<!-- whatsnew: home -->\nold"},
        {"id": 3, "body": "<!-- whatsnew: garden -->\nold"},
        {"id": 4, "body": "<!-- whatsnew -->\nabout all of them"},
    ]
    reporter.publish({"home": "Purr.", "tom@work --> x": "Nap."})
    assert github.writes == [
        ("PATCH", "/repos/octo/cat/issues/comments/2", "<!-- whatsnew: home -->\nPurr."),
        ("POST", "/repos/octo/cat/issues/7/comments", "<!-- whatsnew: tom@work --%3E x -->\nNap."),
        ("DELETE", "/repos/octo/cat/issues/comments/3", None),
        ("DELETE", "/repos/octo/cat/issues/comments/4", None),
    ]


def test_no_comment_without_changes(github, whatsnew):
    whatsnew(OPTIONS[0], OPTIONS[0])
    assert not github.writes
    assert github.summary.read_text() == "No configuration changed.\n"


def test_changed_options_have_an_overview(github, whatsnew, summarizer):
    line = {"text": "Purrs instead.", "kind": "change", "systems": []}
    summarizer.answer({"packages": [], "inputs": [], "configurations": [[line]]})
    whatsnew(*OPTIONS)
    assert summarizer.request["configurations"] == [{"name": None, "changes": ["changed cat.sound: meow → purr"]}]
    assert "> [!NOTE]\n> - Purrs instead.\n" in github.writes[0][2]


def test_overview_is_printed_once(github, whatsnew, summarizer):
    old = {**OPTIONS[0], "inputs": {"cats": make_input("a" * 40)}}
    new = {**OPTIONS[1], "inputs": {"cats": make_input("b" * 40)}}
    line = {"text": "Purrs instead.", "kind": "change", "systems": []}
    summarizer.answer({"packages": [], "inputs": [[]], "configurations": [[line]]})
    assert whatsnew(old, new).count("Purrs instead.") == 1


def test_model_is_told_what_was_removed(github, whatsnew, summarizer):
    old = {"options": {"dog.enable": [True]}, "packages": {"dog": make_package("1.0", description="Barks")}}
    summarizer.answer(None)
    whatsnew(old, {"options": {"cat.enable": [True], "cat.toys": [["ball"]]}})
    assert summarizer.request["configurations"][0]["changes"] == [
        "removed package dog: Barks",
        "added cat.enable = true",
        'added cat.toys = ["ball"]',
        "removed dog.enable, which was true",
    ]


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
