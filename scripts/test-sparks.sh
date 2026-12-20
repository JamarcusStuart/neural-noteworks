#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test ! -e .env || { echo 'Run only against a clean source snapshot.'; exit 1; }
docker run --rm -i --network none --read-only --cap-drop ALL   --user "$(id -u):$(id -g)" -v "$PWD:/source:ro" -w /source node:24-alpine node <scripts/test-sparks.cjs
suffix=$(openssl rand -hex 8)
tag="nn-sparks-test-$suffix"
net="$tag"
db="$tag-db"
api="$tag-api"
own_image=0
api_image=${1:-}
cleanup(){
 docker rm -f "$api" "$db" >/dev/null 2>&1 || true
 docker network rm "$net" >/dev/null 2>&1 || true
 docker image rm "$tag:db" >/dev/null 2>&1 || true
 if [[ $own_image == 1 ]]; then docker image rm "$tag:api" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT
if [[ -z "$api_image" ]]; then
 own_image=1
 docker build -t "$tag:api" backend
 api_image="$tag:api"
fi
docker build -t "$tag:db" -f setup/Dockerfile .
docker network create --internal "$net" >/dev/null
pgpw=$(openssl rand -hex 24)
runtime=$(openssl rand -hex 24)
auth=$(openssl rand -hex 24)
cleanup_pw=$(openssl rand -hex 24)
fixture=$(openssl rand -hex 24)
docker run -d --name "$db" --network "$net" --network-alias db  --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=256m  -e POSTGRES_DB=neural_notes -e POSTGRES_PASSWORD="$pgpw"  -e RUNTIME_PASSWORD="$runtime" -e AUTH_PASSWORD="$auth" -e CLEANUP_PASSWORD="$cleanup_pw" "$tag:db" >/dev/null
ready=0
for i in {1..100}; do
 if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres -d neural_notes >/dev/null 2>&1 && docker exec "$db" psql -XAt -U postgres -d neural_notes -c 'SELECT ready FROM auth_private.installation_ready' 2>/dev/null | grep -qx t; then ready=1; break; fi
 sleep 1
done
if [[ $ready != 1 ]]; then docker logs --tail 40 "$db"; exit 1; fi
# Prove migration idempotence on the new database.
docker exec -i "$db" psql -Xq -U postgres -d neural_notes -v ON_ERROR_STOP=1 <setup/sparks-galaxy.sql
docker run -d --name "$api" --network "$net"  -e NODE_ENV=test -e APP_ORIGIN=http://sparks.example.test  -e DATABASE_URL="postgresql://neural_runtime:$runtime@db/neural_notes"  -e AUTH_DATABASE_URL="postgresql://neural_auth:$auth@db/neural_notes"  -e ATTACHMENT_STORAGE_DIR=/app/media "$api_image" >/dev/null
ready=0
for i in {1..60}; do
 if docker exec "$api" node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then ready=1; break; fi
 sleep 1
done
if [[ $ready != 1 ]]; then docker logs --tail 40 "$api"; exit 1; fi
hash=$(docker exec -e FIXTURE_PASSWORD="$fixture" "$api" node --input-type=module -e 'import argon2 from "argon2"; console.log(await argon2.hash(process.env.FIXTURE_PASSWORD,{type:argon2.argon2id}))')
docker exec -i "$db" psql -Xq -U postgres -d neural_notes -v ON_ERROR_STOP=1 -v hash="$hash" <<'SQL'
INSERT INTO public.users(id,email,password_hash,role) VALUES
('30000000-0000-4000-8000-000000000001','alice@example.test',:'hash','admin'),
('30000000-0000-4000-8000-000000000002','bob@example.test',:'hash','user');
INSERT INTO public.workspaces(id,owner_id,name) VALUES
('20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','First'),
('20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001','Second'),
('20000000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000002','Private');
INSERT INTO public.notes(id,workspace_id,title) VALUES
('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','A'),
('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','B'),
('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000003','Foreign');
UPDATE public.notes SET content=jsonb_build_object('type','doc','content',jsonb_build_array(
 jsonb_build_object('type','paragraph','content',jsonb_build_array(jsonb_build_object('type','text','text',repeat('x',50))))))
 WHERE title IN ('A','B');
INSERT INTO public.atlas_note_links(owner_id,a,b,wa,wb) VALUES
('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002');
INSERT INTO public.study_sparks(workspace_id,state) VALUES
('20000000-0000-4000-8000-000000000001',jsonb_build_object('at',floor(extract(epoch from now())),'bank',100000,'upgrades',jsonb_build_object('10000000-0000-4000-8000-000000000001',jsonb_build_object('level',2,'rate',50,'ready',floor(extract(epoch from now()))+300)))),
('20000000-0000-4000-8000-000000000002',jsonb_build_object('at',floor(extract(epoch from now())),'bank',200000,'upgrades',jsonb_build_object('10000000-0000-4000-8000-000000000002',jsonb_build_object('level',1,'rate',5,'ready',0)))),
('20000000-0000-4000-8000-000000000003',jsonb_build_object('at',floor(extract(epoch from now())),'bank',99999));
SQL
docker exec -i -e FIXTURE_PASSWORD="$fixture" "$api" node --input-type=module <scripts/sparks-smoke.mjs
docker exec -i "$db" psql -Xq -U postgres -d neural_notes -v ON_ERROR_STOP=1 <<'SQL'
DELETE FROM public.users WHERE id='30000000-0000-4000-8000-000000000002';
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.study_sparks_accounts WHERE owner_id='30000000-0000-4000-8000-000000000002') THEN RAISE EXCEPTION 'Account cascade failed'; END IF;
END $$;
SQL
echo 'PASS disposable account cascade and full Study Sparks test'
