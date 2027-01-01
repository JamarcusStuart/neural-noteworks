# Portable Windows x64 build

Extract the entire ZIP into a new folder. Close any running instance, then double-click Neural Noteworks.exe. Keep the supporting files together. Local notes remain in Documents/noteworking and settings remain in the normal user profile. No installer or server change is required for this packaging change.

## Repackage the 0.4.0 app.zip on a build machine

Use the original app.zip supplied with the desktop preview. Only maintainers need these steps. Run in a clean directory on Linux with curl, unzip and zip.

```bash
set -eu
echo 'b856db80f50063eda1215d87c1667c059c5423e581d0612861fccd781b380174  app.zip' | sha256sum -c -
curl -fsSL https://github.com/electron/electron/releases/download/v45.8.3/electron-v45.8.3-win32-x64.zip -o runtime.zip
echo 'ecd177071a451c969516cc945187ea1c9dcd5c95804c852081e8d36a994c7600  runtime.zip' | sha256sum -c -
mkdir portable
unzip -q runtime.zip -d portable
mv portable/electron.exe 'portable/Neural Noteworks.exe'
unzip -q app.zip -d portable/resources/app
out="$PWD/Neural-Noteworks-Portable-Windows-x64.zip"
test ! -e "$out"
(cd portable && zip -q -3 -r "$out" 'Neural Noteworks.exe' . -x resources/default_app.asar)
unzip -tq "$out"
```
