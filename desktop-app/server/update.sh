#!/bin/bash
set -euo pipefail
umask 077
kit=$(cd "$(dirname "$0")" && pwd)
cd "$kit"
sha256sum -c SHA256SUMS
docker run --rm -i --network none --user "$(id -u):$(id -g)" -v "$kit:/kit:ro" node:24-alpine node /kit/test.mjs
cd "${1:?Supply live app directory}"
live=$PWD
backup_root=${2:?Supply mounted backup directory}
test -d "$backup_root"
test -s .env
exec 9>"$HOME/.nn-desktop-update"
flock -n 9
sha256sum --quiet -c manifest
route=backend/src/routes
test ! -e "$route/desktop.ts"
test ! -e "$route/pairing.ts"
test ! -e setup/desktop.sql
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
python3 - "$stage" "$kit" <<'PY'
from pathlib import Path as P
import sys,hashlib,shutil
out,kit=map(P,sys.argv[1:])
lines=P('manifest').read_text().splitlines()
for line in lines:
 f=P(line[66:])
 if f.parts[0]!='backend':continue
 assert '..' not in f.parts and not f.is_symlink() and not f.name.startswith('.env')
 (out/f).parent.mkdir(parents=True,exist_ok=True)
 shutil.copy2(f,out/f)
route=out/'backend/src/routes'
p=route/'google.ts'
needle='export function registerGoogleRoutes(app: FastifyInstance, ttl: number) {'
s=p.read_text()
assert s.count(needle)==1
p.write_text("import {desktopRoutes} from './desktop.js'\n"+s.replace(needle,needle+'\n  desktopRoutes(app,ttl)'))
for f in ['desktop.ts','pairing.ts']:shutil.copyfile(kit/f,route/f)
(out/'setup').mkdir()
shutil.copyfile(kit/'desktop.sql',out/'setup/desktop.sql')
for f in [p,route/'desktop.ts',route/'pairing.ts',out/'setup/desktop.sql']:
 name=f.relative_to(out)
 lines=[l for l in lines if P(l[66:])!=name]
 lines.append(hashlib.sha256(f.read_bytes()).hexdigest()+'  ./'+str(name))
(out/'manifest').write_text('\n'.join(sorted(lines,key=lambda l:l[66:]))+'\n')
PY
id=$(bash start.sh ps -q api)
test "$(docker inspect -f '{{.Config.Image}}' "$id" | sed 's/:latest$//')" = noteworks-live-api
old=$(docker inspect -f '{{.Image}}' "$id")
stamp=$(date +%s)
tag=nn-desktop-check:$stamp
docker build -t "$tag" "$stage/backend"
echo 'PASS candidate build'
if [[ ${3:-check} != deploy ]];then exit 0;fi
bash scripts/backup.sh "$backup_root"
sha256sum --quiet -c manifest
save=$(mktemp -d "$live/../desktop-before-XXXXXXXX")
cp -a manifest "$route/google.ts" "$save/"
docker tag "$old" "noteworks-live-api:before-desktop-$stamp"
printf 'cd %q || exit 1\nset -e\nsave=%q\nstamp=%q\n' "$live" "$save" "$stamp" > "$save/rollback.sh"
cat >> "$save/rollback.sh" <<'ROLL'
cp "$save/manifest" manifest
cp "$save/google.ts" backend/src/routes/google.ts
rm -f backend/src/routes/{desktop,pairing}.ts setup/desktop.sql
docker tag "noteworks-live-api:before-desktop-$stamp" noteworks-live-api:latest
bash start.sh up -d --no-deps --no-build --pull never --force-recreate --wait api
ROLL
echo "Rollback: bash $save/rollback.sh"
bash start.sh exec -T db psql -X -U postgres -d neural_notes -v ON_ERROR_STOP=1 < "$kit/desktop.sql"
trap 'trap - ERR; bash "$save/rollback.sh"; exit 1' ERR
for f in "$route"/{google,desktop,pairing}.ts setup/desktop.sql manifest;do cp "$stage/$f" "$f";done
sha256sum --quiet -c manifest
docker tag "$tag" noteworks-live-api:latest
bash start.sh up -d --no-deps --no-build --pull never --force-recreate --wait --wait-timeout 180 api
origin=$(bash start.sh exec -T api printenv APP_ORIGIN)
curl -fsS --retry 5 --retry-all-errors --max-time 10 "$origin/api/auth/desktop" | grep -q 'Generate one-time code'
test "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' -H "Origin: $origin" -H 'Content-Type: application/json' -d '{}' "$origin/api/auth/desktop/code")" = 401
curl -fsS --max-time 10 "$origin/api/health"
trap - ERR
echo 'PASS desktop pairing page and anonymous rejection'
