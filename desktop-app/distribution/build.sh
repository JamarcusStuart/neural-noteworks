#!/bin/bash
# Run from desktop-app/distribution in a clean checkout on Linux x64
set -euo pipefail
test ! -e app && test ! -e linux || exit 1
(cd .. && npm ci --ignore-scripts && npm test && npm run build)
mkdir -p app/frontend out windows/App
cp -a ../desktop ../package*.json ../LICENSE app/
cp -a ../frontend/dist app/frontend/
(cd app && npm ci --ignore-scripts --omit=dev --no-audit --no-fund)
fetch(){
 curl --retry 3 -fsSL "https://github.com/electron/electron/releases/download/v45.8.3/electron-v45.8.3-$1-x64.zip" -o "$1.zip"
 echo "$2  $1.zip" | sha256sum -c -
}
fetch linux 274b637d90afc70e027efac2423161769b4ccc953c3af248d0287af6e6fe5d4c
fetch win32 ecd177071a451c969516cc945187ea1c9dcd5c95804c852081e8d36a994c7600
unzip -q linux.zip -d ../node_modules/electron/dist
curl --retry 3 -fsSL https://github.com/goreleaser/nfpm/releases/download/v2.41.3/nfpm_2.41.3_Linux_x86_64.tar.gz -o nf.tar.gz
echo '22aa6d3bc2ec239d62d3d190bcb036a47f2b24e0c3c6edfccebb6a55fbb2078e  nf.tar.gz' | sha256sum -c -
tar -xzf nf.tar.gz nfpm
PATH="$PWD:$PATH" bash linux.sh
unzip -q win32.zip -d windows/App
mv windows/App/electron.exe "windows/App/Neural Noteworks.exe"
rm -f windows/App/resources/default_app.asar
cp -a app windows/App/resources/app
cp ../windows-launcher/launcher.{c,rc} .
inkscape icon.svg --export-filename=icon.png --export-width=512
convert icon.png -define icon:auto-resize=256,128,64,48,32,16 noteworks.ico
python3 -m venv zig
zig/bin/pip install ziglang==0.13.0
z="$PWD/zig/lib/$(zig/bin/python -c 'import sys;print("python%d.%d"%sys.version_info[:2])')/site-packages/ziglang/zig"
"$z" rc -fo app.res launcher.rc
"$z" cc -target x86_64-windows-gnu -Os -fno-stack-protector -c launcher.c -o app.o
"$z" cc -target x86_64-windows-gnu -nostdlib -Wl,--subsystem,windows -Wl,--entry,WinMainCRTStartup app.o app.res -lkernel32 -luser32 -o "Neural Noteworks.exe"
mv 'Neural Noteworks.exe' windows/
(cd windows && zip -q -3 -r ../out/Neural-Noteworks-Windows-Clean.zip .)
unzip -tq out/*.zip
dpkg-deb -c out/*.deb > deb-list
tar tvf out/*.zst > arch-list
rpm -qplv out/*.rpm > rpm-list
for list in deb-list arch-list rpm-list; do
 grep -E '^-rwsr-xr-x .*chrome-sandbox$' "$list"
 grep -F 'resources/app/desktop/main.mjs' "$list"
done
(cd out && sha256sum *.deb *.rpm *.zst *.zip > SHA256SUMS)
