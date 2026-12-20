#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
test -x broker/noteworks-media
python3 setup/config.py check >/dev/null
test -x /usr/bin/docker
if docker info --format '{{json .SecurityOptions}}' | grep -Eq 'name=(rootless|userns)'; then
 echo 'The broker requires rootful Docker without userns-remap. Run the app without broker or configure a compatible broker.' >&2
 exit 1
fi
units=(var-lib-neuralnoteworks.mount neural-noteworks-media.service neural-noteworks-media.socket)
for u in "${units[@]}"; do
 if sudo test -e "/etc/systemd/system/$u"; then sudo cmp "broker/$u" "/etc/systemd/system/$u"; fi
done
if ! mountpoint -q /var/lib/neuralnoteworks && sudo test -d /var/lib/neuralnoteworks; then
 [[ -z $(sudo ls -A /var/lib/neuralnoteworks) ]]
fi
if grep -q '^BROKER_DIR=' .env && ! grep -qx 'BROKER_DIR=/run/neural-noteworks-media' .env; then
 echo 'Already configured with another broker. Keep it, or use a new configuration.' >&2
 exit 1
fi
sudo bash broker/identities.sh
sudo install -D -m755 broker/noteworks-media /usr/local/libexec/neural-noteworks-media
for u in "${units[@]}"; do sudo install -m644 "broker/$u" "/etc/systemd/system/$u"; done
sudo systemctl daemon-reload
sudo systemd-analyze verify "${units[@]}"
sudo systemctl start var-lib-neuralnoteworks.mount
[[ $(findmnt -n -o FSTYPE /var/lib/neuralnoteworks) == tmpfs ]]
sudo systemctl enable --now neural-noteworks-media.socket
sudo systemctl restart neural-noteworks-media.service
if ! grep -q '^BROKER_DIR=' .env; then echo 'BROKER_DIR=/run/neural-noteworks-media' >>.env; fi
bash start.sh up -d --no-build --wait --wait-timeout 180
bash start.sh exec -T api node --input-type=module - <<'JS'
import http from 'node:http'
http.get({socketPath:process.env.ATTACHMENT_BROKER_SOCKET,path:'/healthz'},r=>{
 if (r.statusCode!==204) throw Error('Broker HTTP '+r.statusCode)
 console.log('PASS API to broker')
}).setTimeout(10000,function(){this.destroy(Error('timeout'))})
JS
bash broker/test.sh
