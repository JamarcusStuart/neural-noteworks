"""Validate the small set of installer settings without evaluating shell code."""
import argparse
import ipaddress
import os
from pathlib import Path
import re
import secrets
import subprocess
from urllib.parse import urlsplit

ENV = Path(".env")
SECRET_KEYS = ("POSTGRES_PASSWORD", "RUNTIME_PASSWORD", "AUTH_PASSWORD", "CLEANUP_PASSWORD")
ALLOWED_KEYS = set(SECRET_KEYS) | {
    "PROJECT_NAME", "WEB_PORT", "APP_ORIGIN", "NODE_ENV", "BROKER_DIR",
    "TLS_CERT_DIR", "HTTPS_BIND", "HTTPS_PORT", "APP_SUBNET", "PROXY_IP", "APP_DYNAMIC_RANGE", "DATA_DIR",
}

def load():
    if ENV.is_symlink() or not ENV.is_file():
        raise ValueError("Expected a regular .env file")
    if ENV.stat().st_mode & 0o077:
        raise ValueError(".env must have mode 0600")
    values = {}
    for line in ENV.read_text().splitlines():
        if not line or line.startswith("#"):
            continue
        key, sep, val = line.partition("=")
        if not sep or key in values or key not in ALLOWED_KEYS or not val:
            raise ValueError("Unexpected or duplicate configuration setting")
        values[key] = val
    return values

def validate(v):
    for k in SECRET_KEYS:
        if not re.fullmatch("[a-f0-9]{64}", v.get(k, "")):
            raise ValueError("Database credentials must use the generated format")
    if "CLEANUP_PASSWORD" in v and not re.fullmatch("[a-f0-9]{64}", v["CLEANUP_PASSWORD"]):
        raise ValueError("Invalid cleanup credential")
    project = v.get("PROJECT_NAME", "noteworks-rc2")
    if not re.fullmatch("[a-z][a-z0-9-]{0,47}", project):
        raise ValueError("Invalid project name")
    def port(key):
        value = v.get(key, "")
        if not re.fullmatch("[1-9][0-9]{0,4}", value) or not 1024 <= int(value) <= 65535:
            raise ValueError("Invalid " + key)
        return int(value)
    web = port("WEB_PORT")
    origin = v.get("APP_ORIGIN", "")
    u = urlsplit(origin)
    if not u.hostname or not re.fullmatch("[a-z0-9.-]+", u.hostname) or u.username or u.password or u.path or u.query or u.fragment:
        raise ValueError("Specify an origin without a path, credentials or query")
    if u.netloc != u.hostname + (":" + str(u.port) if u.port is not None else ""):
        raise ValueError("Origin must be canonical")
    if u.scheme == "https":
        if v.get("NODE_ENV") != "production" or u.port != port("HTTPS_PORT") or port("HTTPS_PORT") == web:
            raise ValueError("HTTPS origin requires production mode and a distinct matching HTTPS_PORT")
        cert = v.get("TLS_CERT_DIR", "")
        if not re.fullmatch(r"/[a-zA-Z0-9_./-]+", cert) or not Path(cert).is_absolute():
            raise ValueError("Specify a TLS certificate directory")
        bind = ipaddress.IPv4Address(v["HTTPS_BIND"])
        network = ipaddress.IPv4Network(v["APP_SUBNET"])
        if not network.is_private or network.prefixlen != 29 or str(network[2]) != v["PROXY_IP"]:
            raise ValueError("Specify a private /29 network and its second host for PROXY_IP")
        if v.get("APP_DYNAMIC_RANGE") != str(list(network.subnets(new_prefix=30))[1]):
            raise ValueError("Dynamic allocation must use the upper /30, outside the reserved proxy address")
    elif u.scheme == "http":
        if u.hostname not in ("localhost", "127.0.0.1") or u.port != web or v.get("NODE_ENV") != "test":
            raise ValueError("HTTP preview must use localhost with test mode")
        if set(v) & {"TLS_CERT_DIR","HTTPS_BIND","HTTPS_PORT","APP_SUBNET","PROXY_IP","APP_DYNAMIC_RANGE"}:
            raise ValueError("Remove HTTPS settings from an HTTP preview")
    else:
        raise ValueError("Expected HTTP or HTTPS origin")
    if "BROKER_DIR" in v and not re.fullmatch(r"/[a-zA-Z0-9_./-]+", v["BROKER_DIR"]):
        raise ValueError("Invalid broker directory")
    if "DATA_DIR" in v:
        d = v["DATA_DIR"]
        if not re.fullmatch(r"/[a-zA-Z0-9_./-]+", d) or ".." in Path(d).parts:
            raise ValueError("DATA_DIR must be a canonical absolute directory")
    return project, u.scheme

def write(v, *, create):
    # Use generated/simple values only. A private file even when umask is permissive.
    flags = os.O_WRONLY | os.O_CREAT | os.O_NOFOLLOW | (os.O_EXCL if create else os.O_TRUNC)
    fd = os.open(ENV, flags, 0o600)
    with os.fdopen(fd, "w") as f:
        for k, val in v.items():
            f.write(k + "=" + val + "\n")

def main():
    p = argparse.ArgumentParser()
    commands = p.add_subparsers(dest="action", required=True)
    init = commands.add_parser("init")
    init.add_argument("--project", default="noteworks")
    init.add_argument("--port", type=int, default=3011)
    init.add_argument("--origin")
    init.add_argument("--https-port", type=int, default=1999)
    init.add_argument("--https-bind", default="127.0.0.1")
    init.add_argument("--app-subnet", default="172.30.199.0/29")
    init.add_argument("--cert-dir")
    init.add_argument("--data-dir")
    commands.add_parser("check")
    args = p.parse_args()
    if args.action == "init":
        origin = args.origin or "http://localhost:" + str(args.port)
        v = {key: secrets.token_hex(32) for key in SECRET_KEYS}
        v.update(PROJECT_NAME=args.project, WEB_PORT=str(args.port), APP_ORIGIN=origin, NODE_ENV="test")
        if urlsplit(origin).scheme == "https":
            network = ipaddress.IPv4Network(args.app_subnet)
            v.update(NODE_ENV="production", HTTPS_PORT=str(args.https_port),
                     HTTPS_BIND=args.https_bind, APP_SUBNET=str(network), PROXY_IP=str(network[2]),
                     APP_DYNAMIC_RANGE=str(list(network.subnets(new_prefix=30))[1]),
                     TLS_CERT_DIR=args.cert_dir or "/etc/neural-noteworks/" + args.project)
        if args.data_dir:
            v["DATA_DIR"] = args.data_dir
        project, _ = validate(v)
        if ENV.exists() or ENV.is_symlink():
            raise ValueError("Configuration already exists. Preserve it and use a separate directory for another instance.")
        for command in (["docker", "ps", "-aq"], ["docker", "volume", "ls", "-q"], ["docker","network","ls","-q"]):
            if subprocess.check_output(command + ["--filter", "label=com.docker.compose.project=" + project], text=True).strip():
                raise ValueError("Docker project already exists. Choose a new project name or recover the original .env.")
        write(v, create=True)
        print("Created private configuration for " + project)
    else:
        v = load()
        project, scheme = validate(v)
        print(project)
        print(scheme)
        print("media" if "BROKER_DIR" in v else "no-media")
        print("bind-data" if "DATA_DIR" in v else "named-data")

if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as e:
        raise SystemExit("Configuration error: " + (str(e) if isinstance(e, ValueError) else "missing or inaccessible setting"))
