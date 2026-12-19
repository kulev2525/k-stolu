"""Run the same offline installation and startup checks as the server in CI."""

import hashlib
import os
import tempfile
from pathlib import Path

from ops import receive


def main():
    revision = os.environ["GITHUB_SHA"]
    with (
        tempfile.TemporaryDirectory() as workdir,
        open("release.tar.gz", "rb") as stream,
    ):
        directory = Path(workdir)
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
        stream.seek(0)
        receive.unpack(stream, directory, revision, digest)
        receive.prepare(directory)
        receive.preflight(directory, revision)


if __name__ == "__main__":
    main()
