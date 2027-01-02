# Neural Noteworks Desktop — 0.4.0 preview

A standalone Electron app using the Neural Noteworks editor, graph, calendar, collections and Study Sparks. Windows x64 and Arch Linux preview. See CONNECT.txt for browser pairing and installation. The source is Apache-2.0 licensed.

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

From **Settings → Storage & sync**, select **Server library** and use the existing Neural Noteworks HTTPS origin with its port if applicable. Apply and sign in. If the desktop password form is rejected while browser sign-in works, use **Sign in on the server website**. This opens a temporary isolated window displaying the actual server's password sign-in page. The app verifies the resulting session against that server, and closes the temporary window. It does not read your existing browser cookies or save your password. For security the window cannot navigate to other origins, so it is not a Google OAuth flow.

**Remember this device** encrypts the server session token with the operating system's credential storage. On Linux this requires KWallet or libsecret, not the insecure basic_text fallback. A session is scoped to the exact HTTPS origin (including port), revalidated on startup, and expires according to the server's policy. Signing out revokes it and removes its local encrypted copy. When secure storage is unavailable, the session remains memory-only. Invalid TLS and cross-origin redirects are rejected.

**Import local notes** appears on the server workspace selector. Select individual notes or an entire local workspace, review the server account and consent to the upload. Each import creates clearly named new server workspaces; it never overwrites existing server notes or deletes local PDFs. Selected notes retain formatted content, images, supported videos, required folders, explicit collection membership, favorites and connections between selected notes. The importer excludes unrelated notes, smart collection rules, local preferences and account data. It limits each operation to 100 notes and throttles calls. A failed import can leave partial new workspaces; inspect them before retrying. A private metadata receipt under local/.import-receipts records which notes were acknowledged. Afterward, edit the server copies. Local originals do not automatically sync. No server schema or deployment changes are necessary for these desktop features.

Google-only invitations and cross-server Google identity require a separately configured server-side OpenID Connect integration and an external-browser desktop authorization flow. They are not included in this preview; existing email/password accounts continue to work.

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

Automated integration tests cover migration, editable PDF round trip, title collisions, in-place updates, folder and workspace moves, failed saves, local notes, attachments, graph and collections, server proxy, encrypted session restoration, exact-origin isolation, selected-note import, media remapping, partial failure, PDF backup and restoration. Headless Chromium tests verify actual paginated PDFs (Unicode, formatting, chart, image, embedded source) and real frontend autosave/reload, form autofill, import consent and sign-in navigation using a mock HTTPS API. Native launch and live-server authentication still need real Arch laptop validation. Windows and macOS packages are planned, not yet tested.
