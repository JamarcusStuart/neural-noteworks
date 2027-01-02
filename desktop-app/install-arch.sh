#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
if [[ $(id -u) == 0 ]]; then echo "Run this script as your desktop user, not with sudo."; exit 1; fi
sha256sum --quiet -c SHA256SUMS
electron_bin=$(command -v electron || true)
if [[ -z "$electron_bin" ]]; then
  for candidate in /usr/bin/electron[0-9]*; do
    if [[ -f "$candidate" && -x "$candidate" ]]; then electron_bin="$candidate"; fi
  done
fi
if [[ -z "$electron_bin" ]]; then
  printf '%s\n' 'Electron is required. On Arch Linux install it with:' '  sudo pacman -Syu --needed electron' 'Then run this installer again.'
  exit 1
fi
test -s frontend/dist/index.html
data="${XDG_DATA_HOME:-$HOME/.local/share}"
app="$data/neural-noteworks"
bin="$HOME/.local/bin/neural-noteworks"
mkdir -p "$data/applications" "$HOME/.local/bin"
stage=$(mktemp -d "$data/.neural-noteworks-install.XXXXXXXX")
old=""
trap 'rm -rf -- "$stage"; if [[ -n "$old" && ! -e "$app" ]]; then mv -- "$old" "$app"; fi' EXIT
cp -a desktop package.json package-lock.json LICENSE "$stage/"
if [[ -d runtime-deps/node_modules ]]; then
  cp -a runtime-deps/node_modules "$stage/"
else
  command -v npm >/dev/null || { echo 'Install npm to prepare PDF runtime dependencies.'; exit 1; }
  (cd "$stage" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
fi
mkdir "$stage/frontend"
cp -a frontend/dist "$stage/frontend/"
if [[ -e "$app" ]]; then
  old=$(mktemp -d "$data/.neural-noteworks-previous.XXXXXXXX")
  rmdir "$old"
  mv -- "$app" "$old"
fi
mv -- "$stage" "$app"
printf '#!/usr/bin/env bash\nexec %q %q "$@"\n' "$electron_bin" "$app" > "$bin.tmp"
chmod 755 "$bin.tmp"
mv -f -- "$bin.tmp" "$bin"
escape_desktop() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g; s/%/%%/g'; }
cat > "$data/applications/neural-noteworks.desktop.tmp" <<DESKTOP
[Desktop Entry]
Version=1.0
Type=Application
Name=Neural Noteworks
Comment=Your local-first knowledge network
Exec="$(escape_desktop "$bin")"
Icon=$app/frontend/dist/neural-noteworks-icon.svg
Terminal=false
Categories=Office;Education;
StartupNotify=true
DESKTOP
mv -f "$data/applications/neural-noteworks.desktop.tmp" "$data/applications/neural-noteworks.desktop"
if [[ -n "$old" ]]; then printf 'Previous application files retained in %s\n' "$old"; fi
echo "Installed. Open Neural Noteworks from your application menu or run:"
printf '  %q\n' "$bin"
echo "Your note data is stored separately and was not modified."
