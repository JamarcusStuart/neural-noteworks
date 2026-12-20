#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
if [[ ${1:-} == init ]]; then
 shift
 exec python3 setup/config.py init "$@"
fi
if [[ ! -e .env ]]; then
 python3 setup/config.py init
fi
config=$(python3 setup/config.py check)
mapfile -t options <<< "$config"
# Compose environment variables from the caller must not replace private settings.
unset POSTGRES_PASSWORD RUNTIME_PASSWORD AUTH_PASSWORD CLEANUP_PASSWORD NODE_ENV APP_ORIGIN WEB_PORT BROKER_DIR PROJECT_NAME TLS_CERT_DIR HTTPS_BIND HTTPS_PORT APP_SUBNET PROXY_IP APP_DYNAMIC_RANGE DATA_DIR COMPOSE_PROFILES COMPOSE_PROJECT_NAME COMPOSE_ENV_FILES COMPOSE_FILE
dc=(docker compose -p "${options[0]}" --env-file .env -f compose.yaml)
if [[ "${options[1]}" == https ]]; then dc+=(-f tls.yaml); fi
if [[ "${options[2]}" == media ]]; then dc+=(-f media.yaml); fi
if [[ "${options[3]}" == bind-data ]]; then dc+=(-f data.yaml); fi
if [[ $# -gt 0 ]]; then exec "${dc[@]}" "$@"; fi
"${dc[@]}" up -d --build --wait --wait-timeout 200
count=$("${dc[@]}" exec -T db psql -XAt -U postgres -d neural_notes -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM public.users')
if [[ $count == 0 ]]; then
 echo 'Create the first administrator for this instance.'
 "${dc[@]}" exec api node dist/bootstrap.js
fi
admin=$("${dc[@]}" exec -T db psql -XAt -U postgres -d neural_notes -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM public.users WHERE role='admin' AND disabled_at IS NULL")
if [[ "$admin" == 0 ]]; then
 echo 'No active administrator. For an interrupted legacy installation use the protected bootstrap function as described in docs/installation.md.' >&2
 exit 1
fi
"${dc[@]}" exec -T web wget -qO- http://127.0.0.1:8080/api/health
echo ' Application ready.'
