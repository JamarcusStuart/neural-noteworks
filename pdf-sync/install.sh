#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
project=${1:?Compose project name}
out=${2:?Dedicated absolute output directory}
[[ $project =~ ^[a-z][a-z0-9-]{0,47}$ && $out =~ ^/[a-zA-Z0-9_./-]+$ && $out != *..* && $out != / ]]
[[ $(id -u) != 0 ]]
unit="$project-pdf-sync"
app="/usr/local/lib/$unit"
if sudo test -e "$out"; then
 test -f "$out/.managed-$project" || { echo 'Refusing an unrelated folder'; exit 1; }
else
 sudo install -d -m700 -o "$(id -u)" -g "$(id -g)" "$out"
 touch "$out/.managed-$project"
fi
sudo install -D -m644 -o root -g root sync.py "$app/sync.py"
sudo tee "/etc/systemd/system/$unit.service" >/dev/null <<UNIT
[Unit]
Description=Refresh current note PDFs for $project
After=docker.service
Requires=docker.service
RequiresMountsFor=$out
[Service]
Type=oneshot
User=$(id -un)
Group=$(id -gn)
UMask=0077
ExecStart=/usr/bin/python3 -B $app/sync.py $project $out
TimeoutStartSec=infinity
NoNewPrivileges=yes
PrivateTmp=yes
UNIT
sudo tee "/etc/systemd/system/$unit.timer" >/dev/null <<UNIT
[Unit]
Description=Check for note changes
[Timer]
OnBootSec=45s
OnUnitInactiveSec=15s
AccuracySec=1s
[Install]
WantedBy=timers.target
UNIT
sudo systemctl daemon-reload
sudo systemd-analyze verify "$unit.service" "$unit.timer"
sudo systemctl start "$unit.service"
sudo systemctl enable --now "$unit.timer"
sudo journalctl -u "$unit.service" -n 6 --no-pager
sudo systemctl is-active "$unit.timer"
echo "PDF directory: $out"
