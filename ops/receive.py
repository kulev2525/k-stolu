"""Restricted release receiver for Ubuntu. Installed separately from application code."""

import hashlib
import io
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen

ROOT = Path("/opt/k-stolu-cd")
LIVE = "http://127.0.0.1:8000"
SITE = Path("/etc/k-stolu-site")
MAX_BYTES = 48 * 1024 * 1024
MIN_RECIPES = 21


def log(message):
    subprocess.run(["logger", "-t", "k-stolu-release", "--", message], check=False)


def unpack(stream, directory, revision, digest):
    data = stream.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES or hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("Invalid archive length or checksum")
    size = 0
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        for index, member in enumerate(archive):
            size += member.size
            path = Path(member.name)
            if (
                index >= 512
                or size > 2 * MAX_BYTES
                or not (member.isfile() or member.isdir())
                or not path.parts
                or path.parts[0]
                not in {"REVISION", "backend", "recipes", "frontend", "wheels"}
                or ".." in path.parts
            ):
                raise ValueError("Invalid release member")
            archive.extract(member, directory, filter="data")
    if (directory / "REVISION").read_text().strip() != revision:
        raise ValueError("Revision mismatch")
    if not (directory / "frontend/dist/index.html").is_file():
        raise ValueError("Missing frontend")


def prepare(directory):
    def run(*command):
        subprocess.run(
            command, cwd=directory, check=True, timeout=100, stdin=subprocess.DEVNULL
        )

    run("/usr/bin/python3", "-m", "venv", ".venv")
    run(
        ".venv/bin/python",
        "-m",
        "pip",
        "install",
        "--no-cache-dir",
        "--no-index",
        "--find-links=wheels",
        "--only-binary=:all:",
        "-r",
        "backend/requirements.txt",
    )
    run(".venv/bin/python", "-m", "pip", "check")


def read(base, path):
    with urlopen(base + path, timeout=3) as response:
        return response.read()


def verify(base, revision):
    health = json.loads(read(base, "/api/health"))
    if (
        health.get("status") != "ok"
        or health.get("revision") != revision
        or health.get("recipes", 0) < MIN_RECIPES
    ):
        raise RuntimeError("Unexpected revision or incomplete catalog")
    html = read(base, "/").decode()
    script = re.search(r'src="(/assets/index-[\w-]+\.js)"', html)
    if not script or not read(base, script[1]):
        raise RuntimeError("Missing JS bundle")
    recipes = json.loads(read(base, "/api/recipes"))
    if len(recipes) != health["recipes"]:
        raise RuntimeError("Catalog size mismatch")


def wait_ready(base, revision):
    deadline = time.monotonic() + 15
    while True:
        try:
            if revision:
                verify(base, revision)
            elif (
                not read(base, "/")
                or len(json.loads(read(base, "/api/recipes"))) < MIN_RECIPES
            ):
                raise RuntimeError("Initial release failed to start")
            return
        except (OSError, RuntimeError, ValueError):
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.35)


def preflight(directory, revision):
    # The candidate is never exposed on the public port.
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        process = subprocess.Popen(
            [
                ".venv/bin/python",
                "-m",
                "uvicorn",
                "backend.main:app",
                "--fd",
                str(sock.fileno()),
                "--no-access-log",
            ],
            cwd=directory,
            pass_fds=(sock.fileno(),),
            stdin=subprocess.DEVNULL,
        )
        try:
            wait_ready(f"http://127.0.0.1:{port}", revision)
        finally:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def point(link, target):
    next_link = link.with_suffix(".next")
    next_link.unlink(missing_ok=True)
    next_link.symlink_to(target, target_is_directory=True)
    next_link.replace(link)


def restart():
    subprocess.run(
        ["sudo", "-n", "/usr/bin/systemctl", "restart", "k-stolu.service"],
        check=True,
        timeout=45,
    )


def activate(directory, revision, site):
    link = ROOT / "current"
    previous = link.resolve(strict=True)
    old_revision = previous / "REVISION"
    fallback = old_revision.read_text().strip() if old_revision.is_file() else None
    point(ROOT / "previous", previous)
    point(link, directory)
    try:
        restart()
        wait_ready(LIVE, revision)
        log(f"ready {revision}")
        wait_ready(site, revision)
        log(f"published {revision}")
    except BaseException:
        point(link, previous)
        log(f"rollback {revision} to {previous.name}")
        restart()
        wait_ready(LIVE, fallback)
        raise


def prune():
    keep = {(ROOT / name).resolve() for name in ("current", "previous")}
    for entry in (ROOT / "releases").iterdir():
        if (
            re.fullmatch(r"[a-f0-9]{40}-[\w-]+", entry.name)
            and entry.is_dir()
            and not entry.is_symlink()
            and entry not in keep
        ):
            shutil.rmtree(entry)


def main():
    import fcntl

    match = re.fullmatch(
        r"release ([a-f0-9]{40}) ([a-f0-9]{64})",
        os.environ.get("SSH_ORIGINAL_COMMAND", ""),
    )
    if not match:
        raise SystemExit("Expected release revision checksum")
    revision, digest = match.groups()
    site = SITE.read_text().strip()
    os.umask(0o022)
    with (ROOT / "deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        directory = Path(tempfile.mkdtemp(prefix=revision + "-", dir=ROOT / "releases"))
        try:
            unpack(sys.stdin.buffer, directory, revision, digest)
            log(f"received {revision}")
            # A disconnect after delivery must not interrupt a switch or recovery.
            signal.signal(signal.SIGHUP, signal.SIG_IGN)
            prepare(directory)
            directory.chmod(0o755)
            preflight(directory, revision)
            log(f"preflight {revision}")
            activate(directory, revision, site)
        finally:
            if directory != (ROOT / "current").resolve():
                shutil.rmtree(directory)
        prune()
        print(f"Published {revision}")


if __name__ == "__main__":
    main()
