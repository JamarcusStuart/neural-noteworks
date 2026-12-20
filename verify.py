"""Run on a disposable installation or during an arranged maintenance window."""
import getpass
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
from urllib.parse import urlsplit
import uuid
import sys
os.chdir(Path(__file__).resolve().parent)
sys.path.insert(0, str(Path("setup").resolve()))
from config import load, validate

v = load()
project, scheme = validate(v)
origin = v["APP_ORIGIN"]
u = urlsplit(origin)
with tempfile.TemporaryDirectory(prefix="noteworks-check-") as temp:
    cookie = str(Path(temp) / "cookie")
    header = Path(temp) / "headers"
    def api(path, data=None, *, request_origin=origin, expected=(200,), session=True):
        cmd = ["curl", "--silent", "--show-error", "--max-time", "15",
               "--noproxy", "*", "--dump-header", str(header),
               "--write-out", "\n%{http_code}", "--header", "Origin: " + request_origin]
        if session:
            cmd += ["--cookie", cookie, "--cookie-jar", cookie]
        if scheme == "https":
            cmd += ["--resolve", f"{u.hostname}:{u.port}:{v['HTTPS_BIND'] if v['HTTPS_BIND'] != '0.0.0.0' else '127.0.0.1'}"]
            if os.getenv("NOTEWORKS_TEST_CA"):
                cmd += ["--cacert", os.environ["NOTEWORKS_TEST_CA"]]
        if data is not None:
            cmd += ["--header", "Content-Type: application/json", "--data-binary", "@-"]
        res = subprocess.check_output(cmd + [origin + "/api/" + path],
                                      input=json.dumps(data).encode() if data is not None else b"")
        body, code = res.rsplit(b"\n", 1)
        if int(code) not in expected:
            raise SystemExit(f"Unexpected HTTP status {code.decode()} for {path}")
        return json.loads(body) if body else None

    email = input("Administrator email: ").strip()
    password = getpass.getpass("Password: ")
    api("auth/login", {"email":email,"password":password}, request_origin="https://invalid.example", expected=(403,), session=False)
    api("auth/login", {"email":email,"password":password})
    del password
    cookies = [line.lower() for line in header.read_text().splitlines() if line.lower().startswith("set-cookie: neural_session=")]
    if not cookies or not all("httponly" in c and "samesite=lax" in c for c in cookies):
        raise SystemExit("Missing cookie protections")
    if scheme == "https" and not all("; secure" in c for c in cookies):
        raise SystemExit("Missing Secure cookie")
    api("admin/access", expected=(401,), session=False)
    if not api("admin/access")["allowed"]:
        raise SystemExit("Admin check failed")
    print("PASS secure cookie attributes, origin guard and administrator access")
    label = "Restart check " + uuid.uuid4().hex[:8]
    w = api("workspaces", {"name":label}, expected=(201,))["workspace"]["id"]
    route = "workspaces/" + w + "/notes"
    body = {"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":label}]}]}
    note = api(route, {"title":label,"color":"#83def4","folderId":None,"content":body}, expected=(201,))["note"]
    subprocess.run(["bash","start.sh","stop","web","api","db"],check=True)
    subprocess.run(["bash","start.sh","up","-d","--no-build","--wait","--wait-timeout","180"],check=True)
    for _ in range(15):
        try:
            if api("health")["status"] == "ok":
                break
        except (OSError, subprocess.CalledProcessError, SystemExit):
            pass
        time.sleep(1)
    if not any(n["id"] == note["id"] and n["content"] == body for n in api(route)["notes"]):
        raise SystemExit("Note did not survive restart")
    api("auth/logout", {})
    print("PASS persisted note after container restart. Test workspace retained:", label)
