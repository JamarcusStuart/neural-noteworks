# Neural Noteworks Desktop — 0.1.0 preview

A standalone Electron application using the original Neural Noteworks React editor, graph, calendar, collections and Study Sparks. Arch Linux is the first supported target. The source is Apache-2.0 licensed.

## Install on Arch Linux

1. Download the desktop archive and extract it.
2. Install Electron if you do not already have it: `sudo pacman -Syu --needed electron`.
3. In the extracted directory run `bash install-arch.sh`.
4. Launch Neural Noteworks from your application menu or run `~/.local/bin/neural-noteworks`.

The installer is user-scoped, verifies the package manifest and installs application files under your XDG data directory. Updates leave notes and desktop preferences untouched. Close the app before updating.

## Where your notes live

On first launch, create a workspace. Local mode needs neither a server nor an account. The OS Documents directory contains:

```
noteworking/
  local/workspaces/<workspace-id>/notes/<note-id>.json
  local/media/
  local/trash/
  server-backups/<account-and-server-key>/
```

Notes have stable IDs and are updated in place with atomic writes. Images and videos are independent assets. JSON preserves editable formatting and graph information. Export to a PDF using the editor's PDF command. Automatic PDF mirroring is not included in this preview. Do not manually edit library files while the app is running. Use the application's restore controls for a server backup.

## Connect to a server

From **Settings → Storage & sync**, select **Server library** and enter your existing Neural Noteworks HTTPS origin (including a custom port if used). Apply and sign in using your normal account. Your local library remains separate. The desktop client uses your existing authenticated API, does not install anything on your server, and rejects invalid TLS certificates and cross-origin redirects. Login sessions are held in memory and require sign-in after restarting the desktop process.

Turn on **Redundant notes** to retain laptop copies of server notes. Saved note content is copied immediately; a background pass backs up the full library, graph and media and publishes a verified snapshot. Back up now triggers a fresh pass. If a pass fails, its previous complete snapshot remains intact. Saved-but-not-yet-snapshotted note files remain in recent-saves on disk. Backups are ordinary private files on the laptop, not encrypted by the application. Protect the laptop and its Documents directory appropriately.

To use a backup offline, switch to Local library and select Restore copy. This imports the most recent complete backup into new local workspaces. Local changes are not automatically uploaded or merged. Friends and server administration require a server; local mode does not emulate them. Server-only features depend on the server's version. Local media can use common images and browser-playable video formats; server-side transcoding is not bundled.

## Build from source

Install Node.js 24 or later and npm. Run from this directory:

```bash
npm ci
npm run build
npm test
npm start
```

The prebuilt Linux archive uses the system Electron package, so the installer does not need npm. Do not launch Electron as root or disable its sandbox. For source builds, the Electron dependency is locked in package-lock.json.

## Preview status

Automated tests exercise the real file-backed local API, save/reopen, attachments, note links, collections, calendar, game, server login isolation, redundancy, failed refresh recovery and restoration. A headless Chromium smoke test also exercises the real React editor, offline startup, create/save/reload and storage settings. The actual native Electron window and live-server login must still be verified on a real Arch desktop. Windows and macOS distributions are planned; they are not yet tested.

This application deliberately uses the same editor and API contract as the web project. No server migrations or production deployment are required.
