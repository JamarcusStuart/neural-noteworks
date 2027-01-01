# Neural Noteworks Desktop — 0.2.0 preview

A standalone Electron app using the Neural Noteworks editor, graph, calendar, collections and Study Sparks. Arch Linux is the first supported target. The source is Apache-2.0 licensed.

## Install or update on Arch Linux

Close the running application first. From an extracted prebuilt desktop archive run `bash install-arch.sh`. The archive contains the built frontend and PDF runtime dependencies. On Arch install Electron if needed: `sudo pacman -Syu --needed electron`.

Launch Neural Noteworks from the application menu or run `~/.local/bin/neural-noteworks`. Application files live in the XDG data directory; your note files are separate. Updates retain a previous app directory for recovery. Do not run the application as root.

## Local notes are PDF documents

On first launch, create a workspace. No server or account is needed. Example:

```
Documents/noteworking/
  local/
    library.json
    workspaces/
      Electrical Engineering/
        workspace.json
        notes/
          Circuits/
            Ohm's Law.pdf
          Lab report.pdf
        .media/
      Mathematics/
        workspace.json
        notes/
          Calculus.pdf
    trash/
    .migration-backups/
  server-backups/
```

A PDF opens in a normal viewer and contains an embedded editable Neural Noteworks source attachment. The attachment preserves the original rich-text editing state, graph identity and precise editor media attributes. There is no separate JSON sidecar per active note. Images appear in the rendered pages, while original media assets are retained privately in .media; videos appear as attachment labels in the PDF. The PDF uses print-friendly page flow, so freely positioned media may appear at different vertical locations than in the editor. The **Open PDF** control in a local note opens its saved document with your desktop's default PDF viewer. Export still produces a separate shareable PDF without an editable source attachment.

Saving updates the existing titled PDF atomically. A title or folder change relocates that PDF; two notes with identical titles get numbered filenames. Workspace and note folder names are sanitized for cross-platform filesystem compatibility. Workspace metadata and preferences remain JSON. User-created files not managed by the app are not overwritten. Avoid changing managed filenames or editing the PDF in another application directly; external edits do not update the embedded source. The app uses the embedded document when reopening a note.

### Upgrade from 0.1.0

The first load converts each legacy UUID-named JSON note into a PDF, commits the new workspace filename index, then moves the original JSON into a private hidden .migration-backups directory. Workspace IDs, links, folders, collections, media and Sparks state are preserved. The original recovery files are not part of the active note library. Keep them until you have confirmed your notes open correctly. Make an independent backup before upgrading if you have important data.

## Server connection

From **Settings → Storage & sync**, select **Server library** and use the existing Neural Noteworks HTTPS origin with its port if applicable. Apply and sign in. Session credentials are held in memory, and the desktop client rejects invalid TLS and cross-origin redirects. Local and server libraries stay separate. No server schema or deployment changes are necessary.

**Redundant notes** writes server-acknowledged note content to a PDF and makes complete background snapshots including the graph, folder information and media. Failed or interrupted complete backups leave the previous snapshot intact. An initial recent-saves PDF may show a placeholder until its image downloads. The previous 0.1 JSON snapshot format remains readable for restoration and is replaced by a PDF snapshot upon a successful new backup. Laptop backups are not application-encrypted. To work offline with one, switch to Local library and Restore copy. Local edits do not automatically merge into the server. Server-only friends and admin features require a server and server-version compatibility.

## Build from source

Install Node.js 24+ and npm.

```bash
npm ci --omit=dev --ignore-scripts
npm run build
npm test
find desktop frontend/dist -type f -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS
bash install-arch.sh
```

For development using the npm-managed Electron binary, run `npm ci`, `npm run build`, then `npm start`. The installer uses system Electron and copies the PDF runtime dependencies. A clean source installation prepares them from the locked package versions.

## Preview validation

Automated integration tests cover migration, editable PDF round trip, title collisions, in-place updates, folder and workspace moves, failed saves, local notes, attachments, graph and collections, server proxy, PDF backup and restoration. Headless Chromium tests verify actual paginated PDFs (Unicode, formatting, chart, image, embedded source) and real frontend autosave/reload. Native launch and live-server authentication still need real Arch laptop validation. Windows and macOS packages are planned, not yet tested.
