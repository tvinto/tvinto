"""Puts Tvinto on a Hisense (VIDAA) television: one page on this computer, three steps.

Started by the launcher (launcher/main.go). The page is served to this computer
only. The subscription is kept in memory and in the tile; what Sidee writes down
(the pairing) goes in a folder that is removed at the end.
"""
import json
import os
import secrets
import shutil
import sys
import tempfile
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "Sidee"), os.path.join(HERE, "paho.whl")]
# Before Sidee is loaded: its own folder in the profile is someone else's.
KEPT = tempfile.mkdtemp(prefix="tvinto-tv-")
os.environ["SIDEE_STATE_DIR"] = KEPT

import provider  # noqa: E402
import television  # noqa: E402

VERSION = "1"
# A page in a background tab still asks about once a minute.
QUIET_SECONDS = 300


class Setup:
    """What the page shows. One thing runs at a time."""

    def __init__(self):
        self.lock = threading.Lock()
        self.step, self.busy, self.problem, self.detail = "subscription", "", "", ""
        self.tvs, self.host, self.about = [], "", ""
        self.subscription = None
        self.pin, self.pin_ready, self.cancelled = "", threading.Event(), False
        self.heard = time.monotonic()

    def state(self):
        return {"step": self.step, "busy": self.busy, "problem": self.problem, "tvs": self.tvs,
                "report": self.report()}

    def report(self):
        if not self.problem:
            return ""
        return f"Tvinto za Hisense {VERSION}: {self.problem} {self.detail}".strip() + (f" ({self.about})" if self.about else "")

    def start(self, busy, work):
        with self.lock:
            if self.busy:
                return False
            self.busy, self.problem, self.detail = busy, "", ""

        def run():
            try:
                work()
            except (provider.Refused, television.Failed) as error:
                self.problem, self.detail = error.kind, error.detail
            except television.client.PairingCancelled:
                pass
            except Exception as error:  # its words may hold an address, its kind doesn't
                self.problem, self.detail = "unexpected", type(error).__name__
            finally:
                self.busy = ""

        threading.Thread(target=run, daemon=True).start()
        return True

    def check(self, told):
        def work():
            link = str(told.get("link", ""))
            given = provider.from_link(link) if link.strip() else provider.clean(
                str(told.get("server", "")), str(told.get("user", "")), str(told.get("password", "")))
            if len(television.tile_address(*given)) > television.MOST_LETTERS:
                raise provider.Refused("too_long")
            provider.check(*given)
            self.subscription = given
            self.step = "tv"
            self.look()
        return self.start("checking", work)

    def look(self):
        self.busy = "finding"
        self.tvs = television.find()
        if not self.tvs:
            raise television.Failed("no_tv")

    def find(self, _told):
        return self.start("finding", self.look)

    def pair(self, told):
        host = str(told.get("host", ""))
        parts = host.split(".")
        if self.step != "tv" or len(parts) != 4 or not all(p.isdigit() and int(p) < 256 for p in parts):
            return False

        def work():
            self.pin, self.cancelled = "", False
            self.pin_ready.clear()
            self.host, self.about = host, television.about(host)
            television.pair(host, self.wait_for_pin)
            self.busy = "adding"
            address = television.tile_address(*self.subscription)
            television.add(address)
            self.step = "done"
            television.show(address)
        return self.start("asking", work)

    def wait_for_pin(self):
        self.busy = "pin"
        if not self.pin_ready.wait(television.PIN_SECONDS):
            raise television.Failed("pin_late")
        if self.cancelled:
            raise television.client.PairingCancelled()
        self.busy = "adding"
        return self.pin

    def type_pin(self, told):
        pin = str(told.get("pin", ""))
        if self.busy != "pin" or len(pin) != 4 or not (pin.isascii() and pin.isdigit()):
            return False
        self.pin = pin
        self.pin_ready.set()
        return True

    def cancel(self, _told):
        if self.busy == "pin":
            self.cancelled = True
            self.pin_ready.set()
        return True

    def open(self, _told):
        return self.step == "done" and self.start(
            "opening", lambda: television.show(television.tile_address(*self.subscription)))

    def test(self, _told):
        """The television's own look at the provider and the channels; its answer is on its screen."""
        return self.step == "done" and self.start(
            "opening", lambda: television.show(television.tile_address(*self.subscription, page="test.html")))


def serve(setup, key, port=0):
    with open(os.path.join(HERE, "page.html"), encoding="utf-8") as file:
        page = file.read().encode()
    actions = {"check": setup.check, "find": setup.find, "pair": setup.pair, "pin": setup.type_pin,
               "cancel": setup.cancel, "open": setup.open, "test": setup.test}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def answer(self, status, body=b"", kind="application/json"):
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Frame-Options", "DENY")
            self.end_headers()
            self.wfile.write(body)

        def ours(self):
            """This program's own page: the right name (not a borrowed one) and its key."""
            return (self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"
                    and secrets.compare_digest(self.headers.get("X-Key", "").encode(), key.encode()))

        def do_GET(self):
            if self.path == "/":
                self.answer(200, page, "text/html; charset=utf-8")
            elif self.path == "/state" and self.ours():
                setup.heard = time.monotonic()
                self.answer(200, json.dumps(setup.state()).encode())
            else:
                self.answer(404)

        def do_POST(self):
            size = self.headers.get("Content-Length", "")
            if not self.ours() or not size.isdigit() or int(size) > 16384:
                self.answer(403)
                return
            try:
                told = json.loads(self.rfile.read(int(size)))
            except ValueError:
                told = None
            name = self.path.lstrip("/")
            if name == "quit":
                self.answer(200, b"{}")
                threading.Thread(target=self.server.shutdown, daemon=True).start()
            elif name in actions and isinstance(told, dict) and actions[name](told):
                self.answer(200, json.dumps(setup.state()).encode())
            else:
                self.answer(409)

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


def main():
    # Only the test names these; a person's program picks its own.
    key = os.environ.get("TVINTO_SETUP_KEY") or secrets.token_urlsafe(24)
    setup = Setup()
    try:
        server = serve(setup, key, int(os.environ.get("TVINTO_SETUP_PORT") or 0))

        def leave_when_quiet():
            while time.monotonic() - setup.heard < QUIET_SECONDS:
                time.sleep(5)
            server.shutdown()

        threading.Thread(target=leave_when_quiet, daemon=True).start()
        if not os.environ.get("TVINTO_SETUP_KEY"):
            webbrowser.open(f"http://127.0.0.1:{server.server_port}/#{key}")
        server.serve_forever()
        server.server_close()
    finally:
        shutil.rmtree(KEPT, ignore_errors=True)


if __name__ == "__main__":
    main()
