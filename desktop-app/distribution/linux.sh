#!/bin/bash
set -euo pipefail
mkdir -p out
mkdir linux
cp -a ../node_modules/electron/dist/. linux/
mv linux/electron linux/neural-noteworks
mv linux/chrome-sandbox .
rm -f linux/resources/default_app.asar
cp -a app linux/resources/app
cp ../frontend/public/neural-noteworks-icon.svg icon.svg
chmod -R a+rX linux
for pair in deb:amd64.deb rpm:x86_64.rpm archlinux:x86_64.pkg.tar.zst; do
  nfpm pkg -p "${pair%:*}" -t "out/neural-noteworks-0.4.0-1-${pair#*:}"
done
