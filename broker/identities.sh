#!/usr/bin/env bash
set -euo pipefail
[[ $EUID == 0 ]] || { echo 'Run with sudo'; exit 1; }
getent group docker >/dev/null
# Resolve every collision before changing accounts.
for item in 'neural-broker:2002' 'neural-file-exchange:2000'; do
 name=${item%:*}; gid=${item#*:}
 by_name=$(getent group "$name" || true)
 by_gid=$(getent group "$gid" || true)
 if [[ -n $by_name ]]; then [[ $(cut -d: -f3 <<< "$by_name") == "$gid" ]]; fi
 if [[ -n $by_gid ]]; then [[ $(cut -d: -f1 <<< "$by_gid") == "$name" ]]; fi
done
by_name=$(getent passwd neural-broker || true)
by_uid=$(getent passwd 2002 || true)
if [[ -n $by_uid ]]; then [[ $(cut -d: -f1 <<< "$by_uid") == neural-broker ]]; fi
if [[ -n $by_name ]]; then
 [[ $(cut -d: -f3,4 <<< "$by_name") == 2002:2002 ]]
 [[ $(cut -d: -f7 <<< "$by_name") =~ /(nologin|false)$ ]]
fi
getent group neural-broker >/dev/null || groupadd --gid 2002 neural-broker
getent group neural-file-exchange >/dev/null || groupadd --gid 2000 neural-file-exchange
getent passwd neural-broker >/dev/null || useradd --system --uid 2002 --gid neural-broker --home-dir /var/lib/neuralnoteworks --no-create-home --shell /usr/sbin/nologin neural-broker
echo 'PASS broker system identities'
