"""Finding a VIDAA television and putting the tile on it, through Sidee's own code.

Sidee (github.com/mamsxiii/Sidee, MIT) is what paired the one set this has been
done on; build.py fetches the same release and this only calls it.
"""
import base64
import hashlib
import json
import os
import re
import socket
import ssl
import traceback
from concurrent.futures import ThreadPoolExecutor

from core import client
from provider import PAGE

ICON = "https://raw.githubusercontent.com/tvinto/tvinto/main/brand/png/tvinto-icon-512.png"
NAME = "Tvinto"
# What Sidee itself allows a tile's address.
MOST_LETTERS = 300
PIN_SECONDS = 90


def where(error):
    """An error's kind and the line it came from: its own words may hold an address."""
    lines = [f"{os.path.basename(at.filename)}:{at.lineno}" for at in traceback.extract_tb(error.__traceback__)]
    return " ".join([type(error).__name__, *lines[-3:]])


class Failed(Exception):
    def __init__(self, kind, detail=""):
        super().__init__(kind)
        self.kind, self.detail = kind, detail


def tile_address(server, user, password, page=""):
    """The provider goes after the `#`, which is never sent to the page's server."""
    packed = json.dumps([server, user, password], ensure_ascii=False, separators=(",", ":")).encode()
    return f"{PAGE}/{page}#setup=" + base64.urlsafe_b64encode(packed).decode().rstrip("=")


def tile_id(address):
    """A television keeps the address a tile was first made with, so another address is another tile."""
    return "tvinto_" + hashlib.sha256(address.encode()).hexdigest()[:8]


def _own_addresses():
    found = set()
    try:
        found.update(info[4][0] for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET))
    except OSError:
        pass
    try:  # nothing is sent: this only picks the route to the internet
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as route:
            route.connect(("192.0.2.1", 9))
            found.add(route.getsockname()[0])
    except OSError:
        pass
    return [one for one in found if not one.startswith(("127.", "169.254."))]


def _listens(host):
    try:
        with socket.create_connection((host, client.MQTT_PORT), timeout=1.5):
            return host
    except OSError:
        return None


def find():
    """The televisions that answer; then, as a firewall may eat the answers, those with the right port open."""
    seen = {tv.host: tv.friendly_name for tv in client.discover(timeout=6.0)}
    if not seen:
        near = {f"{own.rsplit('.', 1)[0]}.{last}" for own in _own_addresses() for last in range(1, 255)}
        with ThreadPoolExecutor(64) as pool:
            for host in filter(None, pool.map(_listens, sorted(near))):
                tv = client.fetch_descriptor(host)
                seen[host] = tv.friendly_name if tv else "Hisense TV"
    return [{"host": host, "name": name} for host, name in sorted(seen.items())]


def about(host):
    """The set's model and protocol for the report, without its serial or network numbers."""
    tv = client.fetch_descriptor(host)
    if not tv:
        return "TV bez opisa"
    said = re.findall(r"<(modelName|modelNumber)>([^<]{1,60})<", tv.raw_description)
    said += re.findall(r"\b(vidaa_support|transport_protocol|tv_version|os_version|model_name)\s*=\s*([\w.\-]{1,60})",
                       tv.raw_description)
    return ", ".join(f"{name}={value}" for name, value in said) or "TV bez opisa"


def pair(host, wait_for_pin):
    if not _listens(host):
        raise Failed("tv_closed")
    try:
        client.pair(host, wait_for_pin, timeout=30.0)
    except client.PairingCancelled:
        raise
    except ssl.SSLError as error:
        raise Failed("tv_refused", f"TLS {error.reason or ''}".strip()) from None
    except TimeoutError as error:
        said = str(error)
        if "did not display" in said:
            raise Failed("no_pin") from None
        if "token" in said:
            raise Failed("tv_refused", "bez tokena") from None
        raise Failed("pin_late") from None
    except ConnectionError as error:
        code = re.search(r"rc=(\w+)", str(error))
        raise Failed("tv_refused", code.group(0) if code else type(error).__name__) from None
    except ValueError as error:
        raise Failed("pin_wrong" if "incorrect" in str(error) else "tv_refused", "") from None
    except OSError as error:
        raise Failed("tv_closed", where(error)) from None


def add(address):
    name = tile_id(address)
    listed = client.add_tile(client.Session.load(), name, NAME, address, ICON)
    if not any(client.tile_matches_request(one, name, address) for one in listed):
        raise Failed("tile_refused", f"popis={len(listed)}")


def show(address):
    client.launch_tile(client.Session.load(), tile_id(address), NAME, address)
