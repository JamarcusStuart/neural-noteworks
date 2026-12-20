#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test ! -e .env
cert=$(mktemp -d /tmp/noteworks-ci-cert.XXXXXXXX)
finish() {
 local status=$?
 if ((status)); then bash start.sh ps -a || true; bash start.sh logs --tail 80 db api web || true; fi
 bash start.sh down -v || true
 sudo rm -rf -- "$cert"
}
trap finish EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout "$cert/privkey.pem" -out "$cert/fullchain.pem" -subj /CN=localhost -addext subjectAltName=DNS:localhost >/dev/null 2>&1
sudo chown root:101 "$cert" "$cert/privkey.pem"
sudo chmod 750 "$cert"
sudo chmod 440 "$cert/privkey.pem"
sudo chmod 444 "$cert/fullchain.pem"
# A readable public CA copy outside the nginx-only directory.
ca=$(mktemp)
sudo cat "$cert/fullchain.pem" > "$ca"
trap 'finish; rm -f "$ca"' EXIT
bash start.sh init --project noteworks-ci --port 3011 --origin https://localhost:1999 --https-port 1999 --cert-dir "$cert"
bash start.sh build
bash start.sh up -d --no-build --wait --wait-timeout 200
password=$(openssl rand -hex 24)
printf '%s' "$password" | bash start.sh exec -T api node --input-type=module -e '
import { Pool } from "pg";
import argon2 from "argon2";
let pw = ""; for await (const chunk of process.stdin) pw += chunk;
const hash = await argon2.hash(pw, {type:argon2.argon2id,memoryCost:65536,timeCost:3,parallelism:1,hashLength:32});
const pool = new Pool({connectionString:process.env.AUTH_DATABASE_URL});
try {await pool.query("SELECT auth.bootstrap_user($1,$2)", ["ci@example.test",hash]);}
finally {await pool.end();}
'
printf 'ci@example.test\n%s\n' "$password" | NOTEWORKS_TEST_CA="$ca" python3 verify.py
bash pdf-sync/check.sh noteworks-ci
# Test with no attached media and confirm that the database dump restores.
backup=$(mktemp -d)
trap 'finish; rm -f "$ca"; rm -rf "$backup"' EXIT
bash scripts/backup.sh "$backup"
unset password
