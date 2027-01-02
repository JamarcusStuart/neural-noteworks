# Neural Noteworks Desktop 0.4.0

Find the latest **Desktop** preview on the [releases page](https://github.com/JamarcusStuart/neural-noteworks/releases). All builds target x86-64. Close any running copies before switching versions. Local notes stay under Documents/noteworking. Copy that folder somewhere safe before upgrading.

| Platform | How to open or install |
|---|---|
| Windows 11 | Extract the entire ZIP and run Neural Noteworks.exe. Keep App beside it. |
| Arch Linux | `sudo pacman -U ./neural-noteworks-0.4.0-1-x86_64.pkg.tar.zst` |
| Debian / Ubuntu | `sudo apt install ./neural-noteworks-0.4.0-1-amd64.deb` |
| Fedora | `sudo dnf install ./neural-noteworks-0.4.0-1-x86_64.rpm` |

Run Linux commands in your download directory. Open Neural Noteworks from the application menu or launch /usr/bin/neural-noteworks. Older per-user Arch launchers can take precedence over the system command. The packages include Electron and use its Linux sandbox. They are unsigned previews. Review SHA256SUMS before installing.

Local mode works without a server. For browser pairing see [Connect](../CONNECT.txt). This package does not update an existing server.

## Building

Use a clean desktop-preview checkout on Ubuntu 24.04 with Inkscape, Node 24, Python venv, ImageMagick, zip, unzip, curl, rpm and zstd. Run bash build.sh in this directory. Release assets appear in out. The desktop workflow tests the application and creates a prerelease on pushes to desktop-preview.
