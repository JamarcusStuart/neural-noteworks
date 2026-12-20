import hashlib
from pathlib import Path
import tempfile
import tarfile
import importlib.util
spec=importlib.util.spec_from_file_location("verify_media", Path(__file__).with_name("verify-media.py"))
verify=importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)
def check_test_media():
    with tempfile.TemporaryDirectory() as d:
        root=Path(d)
        key="b"*64
        obj=root/"objects"/key
        obj.parent.mkdir()
        obj.write_bytes(b"test attachment")
        sha=hashlib.sha256(obj.read_bytes()).hexdigest()
        (root/"expected").write_text(key+" "+sha+"\n")
        def archive():
            with tarfile.open(root/"media.tar","w") as t:
                t.add(obj.parent,arcname="objects")
        archive()
        verify.check(root)
        obj.write_bytes(b"changed")
        archive()
        try: verify.check(root)
        except ValueError: pass
        else: raise AssertionError("changed attachment accepted")
        obj.unlink()
        obj.symlink_to("/etc/passwd")
        archive()
        try: verify.check(root)
        except ValueError: pass
        else: raise AssertionError("symbolic link accepted")
