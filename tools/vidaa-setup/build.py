"""Builds Tvinto-na-TV.exe (Windows, x64) from pinned downloads. Needs Go.

    python build.py            dist/Tvinto-na-TV.exe
    python build.py --app      dist/app only, for running it without Windows

Sidee's release carries the key the TV asks of the phone app, so it is fetched
here and never kept in this repository.
"""
import hashlib
import io
import os
import shutil
import subprocess
import sys
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, "dist")
SIDEE = ("https://github.com/mamsxiii/Sidee/releases/download/v0.2.0/sidee-windows.zip",
         "1dc006b42361fd2f005573fa699b7ac0e2a437066b3607e0d825d60871528413")
PAHO = ("https://files.pythonhosted.org/packages/c4/cb/00451c3cf31790287768bb12c6bec834f5d292eaf3022afc88e14b8afc94/paho_mqtt-2.1.0-py3-none-any.whl",
        "6db9ba9b34ed5bc6b6e3812718c7e06e2fd7444540df2455d2c51bd58808feee")
# The checksum Sidee's own start-windows.ps1 holds for this file.
PYTHON = ("https://www.python.org/ftp/python/3.13.16/python-3.13.16-embed-amd64.zip",
          "97dae5274cc54867065e8d5a3226e48c35017ed332a0fdb0e27d5b5821961297")
WANTED = ("LICENSE", "core/__init__.py", "core/client.py", "core/platform_support.py", "core/protocol.py",
          "core/tv-client.bundle")


def fetch(what):
    address, expected = what
    with urllib.request.urlopen(address, timeout=120) as answer:
        body = answer.read()
    if hashlib.sha256(body).hexdigest() != expected:
        raise SystemExit("Not the file this was built for: " + address)
    return body


def program():
    files = {"app/paho.whl": fetch(PAHO)}
    with zipfile.ZipFile(io.BytesIO(fetch(SIDEE))) as sidee:
        for name in WANTED:
            files["app/Sidee/" + name] = sidee.read("Sidee/" + name)
    for name in ("app.py", "page.html", "provider.py", "television.py"):
        with open(os.path.join(HERE, name), "rb") as file:
            files["app/" + name] = file.read()
    return files


def main():
    shutil.rmtree(DIST, ignore_errors=True)
    os.makedirs(DIST)
    files = program()
    if "--app" in sys.argv:
        for name, body in files.items():
            path = os.path.join(DIST, *name.split("/"))
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as file:
                file.write(body)
        return
    with zipfile.ZipFile(io.BytesIO(fetch(PYTHON))) as python:
        for name in python.namelist():
            files["python/" + name] = python.read(name)
    payload = os.path.join(HERE, "launcher", "payload.zip")
    with zipfile.ZipFile(payload, "w", zipfile.ZIP_DEFLATED) as archive:
        for name in sorted(files):
            # A fixed date, so the same sources give the same file.
            archive.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), files[name], zipfile.ZIP_DEFLATED)
    target = os.path.join(DIST, "Tvinto-na-TV.exe")
    subprocess.run(["go", "build", "-trimpath", "-ldflags", "-s -w -H windowsgui", "-o", target, "."],
                   cwd=os.path.join(HERE, "launcher"), check=True,
                   env={**os.environ, "GOOS": "windows", "GOARCH": "amd64", "CGO_ENABLED": "0"})
    with open(target, "rb") as file:
        print(hashlib.sha256(file.read()).hexdigest(), os.path.basename(target))


if __name__ == "__main__":
    main()
