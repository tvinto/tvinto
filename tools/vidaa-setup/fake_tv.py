"""A stand-in VIDAA television for the test: its description, and just enough of
its MQTT broker to show a PIN, give a token and keep tiles.

    python fake_tv.py [--refuse] [--no-tiles]     PIN 4821, on 127.0.0.1

It checks what a set checks as far as is known; it cannot say whether a real one agrees.
"""
import json
import os
import socketserver
import ssl
import sys
import tempfile
import threading
import time
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, "dist", "app", "Sidee"), os.path.join(HERE, "dist", "app", "paho.whl")]
from core import client, protocol  # noqa: E402

PIN = 4821


class FakeTv:
    def __init__(self, refuse=False, tiles_allowed=True):
        self.refuse, self.tiles_allowed = refuse, tiles_allowed
        self.tiles, self.opened, self.servers = [], [], []

    def start(self):
        tv = self

        class Description(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def do_GET(self):
                body = (b"<root><friendlyName>Dnevna soba</friendlyName><modelName>55A6K</modelName><modelDescription>"
                        b"vidaa_support=1\ntransport_protocol=3000\nmac=aa:bb:cc:dd:ee:ff</modelDescription></root>")
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        class Broker(socketserver.BaseRequestHandler):
            def handle(self):
                try:
                    tv.talk(self.request)
                except (OSError, EOFError):
                    pass

        class Threaded(socketserver.ThreadingTCPServer):
            daemon_threads = allow_reuse_address = True

            def handle_error(self, *_args):  # a port scan is not a TLS client
                pass

        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "both.pem")
            with open(path, "wb") as file:
                file.write(b"".join(client._load_client_pem_key()))
            context.load_cert_chain(path)
        description = ThreadingHTTPServer(("127.0.0.1", 18400), Description)
        broker = Threaded(("127.0.0.1", client.MQTT_PORT), Broker)
        broker.socket = context.wrap_socket(broker.socket, server_side=True)
        self.servers = [description, broker]
        for server in self.servers:
            threading.Thread(target=server.serve_forever, daemon=True).start()
        return self

    def stop(self):
        for server in self.servers:
            server.shutdown()
            server.server_close()

    def talk(self, line):
        def exactly(count):
            got = b""
            while len(got) < count:
                more = line.recv(count - len(got))
                if not more:
                    raise EOFError
                got += more
            return got

        def packet():
            first, size, shift = exactly(1)[0], 0, 0
            while True:
                byte = exactly(1)[0]
                size |= (byte & 127) << shift
                shift += 7
                if byte < 128:
                    return first, exactly(size)

        def text(body, at):
            end = at + 2 + int.from_bytes(body[at:at + 2], "big")
            return body[at + 2:end].decode(), end

        def publish(topic, payload):
            body = len(topic).to_bytes(2, "big") + topic.encode() + payload.encode()
            size, left = b"", len(body)
            while True:
                left, low = left >> 7, left & 127
                size += bytes([low | (128 if left else 0)])
                if not left:
                    break
            line.sendall(b"\x30" + size + body)

        first, body = packet()
        _name, at = text(body, 0)
        who, at = text(body, at + 4)
        user, at = text(body, at)
        password, _ = text(body, at)
        clock = int(user.split("$")[1]) ^ protocol.XOR_MASK
        knows = password.startswith("token-") or protocol.session_credentials(who.split("$")[0], clock)[2] == password
        if self.refuse or not knows or abs(clock - time.time()) > 60:
            line.sendall(b"\x20\x02\x00\x05")
            return
        line.sendall(b"\x20\x02\x00\x00")
        mobile = protocol.tv_topics(who)["mobile"]
        while True:
            first, body = packet()
            if first >> 4 == 8:
                line.sendall(b"\x90\x03" + body[:2] + b"\x00")
            elif first >> 4 == 12:
                line.sendall(b"\xd0\x00")
            elif first >> 4 == 14:
                return
            elif first >> 4 == 3:
                topic, at = text(body, 0)
                said, action = body[at:].decode(), topic.rsplit("/", 1)[1]
                if action == "vidaa_app_connect":
                    publish(mobile + "ui_service/data/authentication", "")
                elif action == "authenticationcode":
                    good = json.loads(said)["authNum"] == PIN
                    publish(mobile + "ui_service/data/authenticationcode", json.dumps({"result": 1 if good else 0}))
                elif action == "gettoken":
                    publish(mobile + "platform_service/data/tokenissuance",
                            json.dumps({"accesstoken": "token-a", "refreshtoken": "token-r"}))
                elif action == "uievent" and self.tiles_allowed:
                    info = json.loads(said)["app_info"]
                    # A set keeps the address a tile was first made with.
                    if info["Id"] not in [tile["appId"] for tile in self.tiles]:
                        self.tiles.append({"appId": info["Id"], "name": info["Title"], "url": info["URL"]})
                elif action == "applist":
                    publish(mobile + "ui_service/data/applist", json.dumps(self.tiles))
                elif action == "launchapp":
                    self.opened.append(json.loads(said)["url"])


if __name__ == "__main__":
    FakeTv("--refuse" in sys.argv, "--no-tiles" not in sys.argv).start()
    print("Fake television on 127.0.0.1, PIN", PIN, formatdate(), flush=True)
    threading.Event().wait()
