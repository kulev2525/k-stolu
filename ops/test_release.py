import hashlib
import io
import tarfile
from pathlib import Path

import pytest

from ops import receive


def archive_for(*items):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:gz") as archive:
        for name, value in items:
            info = tarfile.TarInfo(name)
            info.size = len(value)
            archive.addfile(info, io.BytesIO(value))
    data = buffer.getvalue()
    return io.BytesIO(data), hashlib.sha256(data).hexdigest()


def test_release_must_match_expected_revision_and_digest(tmp_path):
    revision = "a" * 40
    stream, checksum = archive_for(
        ("REVISION", revision.encode()), ("frontend/dist/index.html", b"OK")
    )
    with pytest.raises(ValueError, match="checksum"):
        receive.unpack(stream, tmp_path, revision, "0" * 64)
    stream.seek(0)
    with pytest.raises(ValueError, match="Revision"):
        receive.unpack(stream, tmp_path, "b" * 40, checksum)
    stream.seek(0)
    receive.unpack(stream, tmp_path, revision, checksum)
    assert (tmp_path / "frontend/dist/index.html").read_bytes() == b"OK"


def test_rejects_files_outside_release(tmp_path):
    stream, checksum = archive_for(("frontend/../../extra", b""))
    with pytest.raises(ValueError, match="member"):
        receive.unpack(stream, tmp_path, "a" * 40, checksum)


@pytest.mark.parametrize("fail_at", [None, "https://site", receive.LIVE])
def test_rolls_back_when_service_or_public_check_fails(tmp_path, monkeypatch, fail_at):
    # Exercise the real link swap on Linux, without touching systemd.
    previous = tmp_path / "initial"
    candidate = tmp_path / "candidate"
    candidate.mkdir()
    previous.mkdir()
    (previous / "REVISION").write_text("v1")
    try:
        receive.point(tmp_path / "current", previous)
    except OSError as exc:
        if getattr(exc, "winerror", None) == 1314:
            pytest.skip("Symlink creation requires Windows Developer Mode")
        raise
    restarts = []
    calls = []

    def check(url, revision):
        calls.append((url, revision))
        if url == fail_at and revision == "v2":
            raise RuntimeError("unhealthy")

    def current():
        return Path(tmp_path / "current").resolve()

    monkeypatch.setattr(receive, "ROOT", tmp_path)
    monkeypatch.setattr(receive, "wait_ready", check)
    monkeypatch.setattr(receive, "restart", lambda: restarts.append(current()))
    monkeypatch.setattr(receive, "log", lambda _: None)
    if fail_at:
        with pytest.raises(RuntimeError, match="unhealthy"):
            receive.activate(candidate, "v2", "https://site")
        assert restarts == [candidate, previous]
        assert current() == previous
        assert calls[-1] == (receive.LIVE, "v1")
    else:
        receive.activate(candidate, "v2", "https://site")
        assert restarts == [candidate]
        assert calls == [(receive.LIVE, "v2"), ("https://site", "v2")]
        assert current() == candidate
    assert (tmp_path / "previous").resolve() == previous
