"""Puts the tiles on the television through Sidee's own code, without its page.

Run with the Python that Sidee's `start-windows.ps1 -PrepareOnly` sets up:

    python tile.py <Sidee folder> find            the televisions on this network
    python tile.py <Sidee folder> pair <address>  waits for the PIN typed in tile.html
    python tile.py <Sidee folder> add test|app
    python tile.py <Sidee folder> open test|app

The tiles' addresses hold the subscription's password. They come from
podaci/adrese.json, which tile.html wrote on this computer, and are never
printed: neither here nor in an error.
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "podaci")
ICON = "https://raw.githubusercontent.com/tvinto/tvinto/main/brand/png/tvinto-icon-512.png"
TILES = {"test": ("tvinto_test", "Tvinto test"), "app": ("tvinto", "Tvinto")}
PIN_WAIT_SECONDS = 180
# What Sidee itself allows a tile's address.
MOST_LETTERS = 300


def wait_for_pin(*_args, **_kwargs):
    path = os.path.join(DATA, "pin.json")
    if os.path.exists(path):
        os.remove(path)
    print("Upisi PIN s TV-a na stranicu na laptopu.", flush=True)
    until = time.time() + PIN_WAIT_SECONDS
    while time.time() < until:
        try:
            with open(path, encoding="utf-8") as file:
                return str(json.load(file)["pin"])
        except (OSError, ValueError):
            time.sleep(0.5)
    raise TimeoutError("Nitko nije upisao PIN.")


def run(client, command, rest):
    if command == "find":
        found = client.discover(timeout=8.0)
        for tv in found:
            print(tv)
        return 0 if found else 1
    if command == "pair":
        client.pair(rest[0], wait_for_pin, timeout=PIN_WAIT_SECONDS + 60.0)
        print("Upareno.")
        return 0
    app_id, name = TILES[rest[0]]
    with open(os.path.join(DATA, "adrese.json"), encoding="utf-8") as file:
        address = json.load(file)[rest[0]]
    if command == "add":
        if len(address) > MOST_LETTERS:
            print("Adresa je preduga za plocicu.")
            return 1
        listed = client.add_tile(client.Session.load(), app_id, name, address, ICON)
        there = name in json.dumps(listed, ensure_ascii=False, default=str)
        print("Plocica je na popisu TV-a." if there else "TV nije potvrdio plocicu; pogledaj ekran.")
        return 0 if there else 1
    if command == "open":
        client.launch_tile(client.Session.load(), app_id, name, address)
        print("Poslano TV-u.")
        return 0
    raise SystemExit(__doc__)


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    sys.path.insert(0, os.path.abspath(sys.argv[1]))
    from core import client

    try:
        return run(client, sys.argv[2], sys.argv[3:])
    except Exception as error:  # an address in the message must not reach the screen
        import re

        print("Nije uspjelo:", type(error).__name__, re.sub(r"https?://\S+", "[adresa]", str(error)))
        return 1


if __name__ == "__main__":
    sys.exit(main())
