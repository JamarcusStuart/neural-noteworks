"""Check an archive without extracting or following symlinks."""
import hashlib
from pathlib import Path
import re
import sys
import tarfile

def check(root):
    expected = {}
    for line in (root / "expected").read_text().splitlines():
        key, sha = line.split()
        if not re.fullmatch("[a-f0-9]{64}", key) or not re.fullmatch("[a-f0-9]{64}", sha) or key in expected:
            raise ValueError("Invalid attachment index")
        expected[key] = sha
    count = len(expected)
    seen = set()
    with tarfile.open(root / "media.tar", "r|") as tar:
        for m in tar:
            if m.isdir() and m.name == "objects":
                continue
            if not m.isfile() or not re.fullmatch("objects/[a-f0-9]{64}", m.name) or m.name in seen:
                raise ValueError("Unexpected media archive entry")
            seen.add(m.name)
            key = m.name.split("/")[1]
            with tar.extractfile(m) as f:
                h = hashlib.file_digest(f, "sha256").hexdigest()
            if key in expected and expected.pop(key) != h:
                raise ValueError("Attachment hash mismatch")
    if expected:
        raise ValueError("Missing attachments")
    print(f"PASS {count} referenced attachment hashes")

if __name__ == "__main__":
    check(Path(sys.argv[1]))
