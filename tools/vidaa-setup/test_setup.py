"""The whole program against a stand-in television and provider.

    python build.py --app && python -m unittest -v test_setup
    TVINTO_EXE=dist/Tvinto-na-TV.exe python -m unittest -v test_setup     (Windows, after build.py)
"""
import base64
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import fake_tv

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import provider  # noqa: E402

KEY, PORT = "test-key", 18555
OPEN = {"Access-Control-Allow-Origin": "*"}


class Provider:
    def __init__(self, headers=OPEN, info=None, hop=None, body=None, status=200):
        class Answer(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def do_GET(self):
                asked = parse_qs(urlsplit(self.path).query)
                if hop and not self.path.startswith("/moved"):
                    self.send_response(302)
                    self.send_header("Location", "/moved" + self.path)
                    for name, value in hop.items():
                        self.send_header(name, value)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                good = asked.get("username") == ["ana+1"] and asked.get("password") == ["lozinka č&?"]
                said = body if body is not None else json.dumps(
                    {"user_info": info or {"auth": 1 if good else 0, "status": "Active"}}).encode()
                self.send_response(status)
                for name, value in headers.items():
                    self.send_header(name, value)
                self.send_header("Content-Length", str(len(said)))
                self.end_headers()
                self.wfile.write(said)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Answer)
        self.address = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def __enter__(self):
        return self

    def __exit__(self, *_error):
        self.server.shutdown()
        self.server.server_close()


class ProviderTest(unittest.TestCase):
    def refused(self, password="lozinka č&?", **how):
        with Provider(**how) as one, self.assertRaises(provider.Refused) as caught:
            provider.check(one.address, "ana+1", password)
        return caught.exception.kind

    def test_a_provider_that_lets_pages_read_it(self):
        with Provider() as one:
            provider.check(one.address, "ana+1", "lozinka č&?")
        with Provider(hop=OPEN) as one:
            provider.check(one.address, "ana+1", "lozinka č&?")

    def test_what_stops_it(self):
        self.assertEqual(self.refused(headers={}), "blocked")
        self.assertEqual(self.refused(headers={"Access-Control-Allow-Origin": "http://other.example"}), "blocked")
        self.assertEqual(self.refused(hop={"X-No": "permission"}), "blocked")
        self.assertEqual(self.refused(password="wrong"), "login")
        self.assertEqual(self.refused(info={"auth": 1, "status": "Expired"}), "inactive")
        self.assertEqual(self.refused(body=b"<html>"), "odd_answer")
        self.assertEqual(self.refused(body=b"", status=403), "login")
        with self.assertRaises(provider.Refused) as caught:
            provider.check("http://127.0.0.1:9", "a", "b")
        self.assertEqual(caught.exception.kind, "unreachable")

    def test_links(self):
        self.assertEqual(provider.from_link(" http://a.example:80/get.php?username=u%2B1&password=p%26&type=m3u_plus "),
                         ("http://a.example:80", "u+1", "p&"))
        self.assertEqual(provider.clean("a.example:8080/", "u", "p")[0], "http://a.example:8080")
        for bad in ("", "http://a.example/list.m3u", "username=u&password=p"):
            with self.assertRaises(provider.Refused):
                provider.from_link(bad)


class ProgramTest(unittest.TestCase):
    def setUp(self):
        exe = os.environ.get("TVINTO_EXE")
        run = [os.path.abspath(exe)] if exe else [sys.executable, "-I", "-B", os.path.join(HERE, "dist", "app", "app.py")]
        self.temp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(self.temp.cleanup)
        places = dict.fromkeys(("TMPDIR", "TEMP", "TMP"), self.temp.name)
        self.program = subprocess.Popen(run, env={**os.environ, **places, "TVINTO_SETUP_KEY": KEY, "TVINTO_SETUP_PORT": str(PORT)})
        self.addCleanup(self.leave)
        self.wait(lambda state: True, 60)

    def leave(self):
        """Asked, not killed: killing the launcher would leave the program it started."""
        if self.program.poll() is None:
            try:
                self.ask("quit", {})
                self.program.wait(20)
            finally:
                self.program.kill()
                self.program.wait()

    def ask(self, name, told=None, key=KEY, host=None):
        headers = {"X-Key": key, "Content-Type": "application/json", **({"Host": host} if host else {})}
        request = urllib.request.Request(f"http://127.0.0.1:{PORT}/{name}", headers=headers,
                                         data=None if told is None else json.dumps(told).encode())
        with urllib.request.urlopen(request, timeout=10) as answer:
            return json.loads(answer.read())

    def wait(self, ready, seconds=60):
        until, state = time.time() + seconds, None
        while time.time() < until:
            try:
                state = self.ask("state")
                if ready(state):
                    return state
            except OSError:
                pass
            time.sleep(0.2)
        self.fail(f"still {state}")

    def idle(self):
        return self.wait(lambda state: not state["busy"])

    def tv(self, **how):
        television = fake_tv.FakeTv(**how).start()
        self.addCleanup(television.stop)
        return television

    def give(self, one):
        self.ask("check", {"link": f"{one.address}/get.php?username=ana%2B1&password=lozinka%20%C4%8D%26%3F&type=m3u"})
        return self.idle()

    def pair(self, pin):
        self.ask("pair", {"host": "127.0.0.1"})
        self.wait(lambda state: state["busy"] == "pin")
        self.ask("pin", {"pin": pin})
        return self.idle()

    def test_from_the_link_to_the_tile(self):
        television = self.tv()
        with Provider() as one:
            self.assertEqual(self.give(one)["step"], "tv")
            state = self.pair("1111")
            self.assertEqual((state["step"], state["problem"]), ("tv", "pin_wrong"))
            state = self.pair(str(fake_tv.PIN))
            self.assertEqual((state["step"], state["problem"]), ("done", ""))
            [tile] = television.tiles
            self.assertEqual(television.opened, [tile["url"]])
            page, packed = tile["url"].split("#setup=")
            self.assertEqual(page, "http://tvinto-tv.surge.sh/")
            self.assertEqual(json.loads(base64.urlsafe_b64decode(packed + "=" * (-len(packed) % 4))),
                             [one.address, "ana+1", "lozinka č&?"])
            self.ask("test", {})
            self.idle()
            self.assertTrue(television.opened[-1].startswith("http://tvinto-tv.surge.sh/test.html#setup="))
        self.ask("quit", {})
        self.assertEqual(self.program.wait(20), 0)
        self.assertEqual(os.listdir(self.temp.name), [], "something was left behind")

    def test_a_provider_that_will_not_do_never_reaches_the_television(self):
        television = self.tv()
        with Provider(headers={}) as one:
            state = self.give(one)
        self.assertEqual((state["step"], state["problem"]), ("subscription", "blocked"))
        for secret in ("ana", "lozinka", "127.0.0.1"):
            self.assertNotIn(secret, state["report"])
        with self.assertRaises(urllib.error.HTTPError):
            self.ask("pair", {"host": "127.0.0.1"})
        self.assertEqual(television.tiles, [])

    def test_a_television_that_refuses(self):
        self.tv(refuse=True)
        with Provider() as one:
            self.give(one)
            self.ask("pair", {"host": "127.0.0.1"})
            state = self.idle()
        self.assertEqual(state["problem"], "tv_refused")
        self.assertIn("55A6K", state["report"])
        self.assertNotIn("aa:bb", state["report"])

    def test_a_television_that_takes_no_tiles(self):
        self.tv(tiles_allowed=False)
        with Provider() as one:
            self.give(one)
            self.assertEqual(self.pair(str(fake_tv.PIN))["problem"], "tile_refused")

    def test_only_its_own_page_may_ask(self):
        for how in ({"key": "other"}, {"host": "evil.example"}):
            with self.assertRaises(urllib.error.HTTPError):
                self.ask("state", **how)


if __name__ == "__main__":
    unittest.main()
