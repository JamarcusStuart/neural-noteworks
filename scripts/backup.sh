#!/usr/bin/env bash
# Run as the operator with Docker access. Never store snapshots in Git.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
config=$(python3 setup/config.py check)
project=${config%%$'\n'*}
[[ $# = 1 && $1 = /* ]] || { echo 'Usage: bash scripts/backup.sh /absolute/path/to/private-backups'; exit 2; }
root=$1
mkdir -p "$root"
[[ -O "$root" && ! -L "$root" ]]
chmod 700 "$root"
root=$(cd "$root" && pwd)
exec 9>.maintenance-lock
flock -n 9
api=$(bash start.sh ps -q api)
db=$(bash start.sh ps -q db)
[[ -n "$api" && -n "$db" ]]
volume=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/media"}}{{.Name}}{{end}}{{end}}' "$api")
[[ "$volume" == "${project}_media" ]]
[[ $(docker volume inspect -f '{{index .Labels "com.docker.compose.project"}}' "$volume") == "$project" ]]
# These scripts serialize cleanup/backup. Do not manually start writers during a snapshot.
[[ -z $(docker ps -q --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=cleanup) ]]
dbimage=$(docker inspect -f '{{.Image}}' "$db")
apiimage=$(docker inspect -f '{{.Image}}' "$api")
tmp=$(mktemp -d "$root/.pending.XXXXXXXX")
paused=0
restore=
finish(){
 if ((paused)); then bash start.sh up -d --no-build --wait --wait-timeout 180 api web || echo 'Restart application manually' >&2; fi
 if [[ -n "$restore" ]]; then docker rm -fv "$restore" >/dev/null || true; fi
}
trap finish EXIT
trap 'exit 1' INT TERM HUP
paused=1
bash start.sh stop -t 45 web api
bash start.sh exec -T db pg_dump -U postgres -Fc neural_notes >"$tmp/db.dump"
docker run --rm --network none --pull never --read-only --user 1000:1000 --cap-drop ALL -v "$volume:/snapshot:ro" --entrypoint tar "$apiimage" -C /snapshot -cf - objects >"$tmp/media.tar"
bash start.sh up -d --no-build --wait --wait-timeout 180 api web
paused=0
# Restore with no application networks or mounted live data.
restore=$(docker run --pull never -d --network none -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=neural_notes --tmpfs /docker-entrypoint-initdb.d:rw,size=1m "$dbimage" postgres -c 'listen_addresses=')
for i in {1..90}; do
 if docker exec "$restore" sh -ec 'test "$(cat /proc/1/comm)" = postgres && pg_isready -U postgres -d neural_notes' >/dev/null 2>&1; then break; fi
 sleep 1
done
docker exec -i "$restore" psql -Xq -U postgres -d neural_notes -v ON_ERROR_STOP=1 < setup/fixture.sql
docker exec -i "$restore" pg_restore -U postgres -d neural_notes --exit-on-error < "$tmp/db.dump"
docker exec "$restore" psql -XAt -U postgres -d neural_notes -v ON_ERROR_STOP=1 -c "SELECT storage_key||' '||sha256 FROM public.attachments" >"$tmp/expected"
python3 scripts/verify-media.py "$tmp"
rm "$tmp/expected"
(cd "$tmp"; sha256sum db.dump media.tar > SHA256SUMS; sha256sum -c SHA256SUMS)
dest="$root/verified-$(date -u +%Y%m%dT%H%M%SZ)-${tmp##*.}"
mv -T "$tmp" "$dest"
bytes=$(stat -c %s "$dest/db.dump")
bash start.sh exec -T db psql -Xq -U postgres -d neural_notes -v ON_ERROR_STOP=1 -v bytes="$bytes" <<'SQL'
INSERT INTO auth_private.admin_backup_log(bytes) VALUES (:'bytes'::bigint);
SQL
echo "PASS restored database and verified media at $dest"
