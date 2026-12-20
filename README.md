<p align="center">
  <img src="frontend/public/neural-noteworks-icon.svg" alt="" width="76">
</p>

<h1 align="center">Neural Noteworks</h1>

<p align="center">A self-hosted notebook that lets you follow an idea across workspaces.</p>

<p align="center">
  <a href="https://github.com/JamarcusStuart/neural-noteworks/actions/workflows/build.yml"><img alt="Build status" src="https://github.com/JamarcusStuart/neural-noteworks/actions/workflows/build.yml/badge.svg?branch=main"></a>
  <a href="LICENSE">Apache 2.0</a> · <a href="docs/installation.md">Installation</a> · <a href="CONTRIBUTING.md">Contributing</a> · <a href="SECURITY.md">Security</a>
</p>

## One note, several ways to find it

Imagine writing a note about a 555 timer during a lecture. File it under **Electronics**, add it to both **Exam review** and **Lab ideas**, then link it to a circuit diagram in a separate project workspace. Each collection points to the same note. Edit it once and the changes appear wherever you open it.

| View | What you can do |
| --- | --- |
| Editor | Format text, highlight passages, insert tables and charts, and print notes. |
| Knowledge graph | Drag nodes, inspect a note and follow connections in the current workspace. |
| Atlas | Open the top-left logo to see workspace hubs and link notes across workspaces. |
| Collections | Group notes by purpose without moving them out of their folders. |
| Calendar | Drag across a time range to schedule an event. |
| Administration | Create accounts, review activity and set per-account attachment limits. |

## Try the preview

**This release candidate supports fresh, private installations and an opt-in HTTPS deployment.** Use a Linux host with Git, Bash, OpenSSL, Python 3 and Docker Compose v2 supporting `--wait`. Builds require internet access. Choose a distinct project name and port per installation.

```bash
git clone https://github.com/JamarcusStuart/neural-noteworks.git
cd neural-noteworks
bash start.sh init --project noteworks --port 3011
bash start.sh
```

Enter the first administrator’s email and password when prompted. Open [localhost:3011](http://localhost:3011) on the host. For a remote server, run this on your computer and leave the terminal open.

```bash
ssh -N -L 3011:127.0.0.1:3011 user@your-server
```

Image and video uploads require the [optional media broker](docs/installation.md#optional-media-broker-on-linux). The default installation runs without it.

## Check your installation

On a disposable installation, run `python3 verify.py`. It signs in, checks administrator access, creates a workspace and note, restarts the stack and reads the note back. **This interrupts active sessions and leaves the test workspace in place.**

| Command | Purpose |
| --- | --- |
| `bash start.sh ps` | Inspect container health |
| `bash start.sh logs --tail 50 api` | Read recent API logs locally |
| `bash start.sh stop` | Stop the stack and retain volumes |
| `bash start.sh` | Build and start again |

## Before using real data

The preview uses HTTP on loopback. For a server reachable outside your host, follow the HTTPS setup in the installation guide, configure certificate renewal and test your backup restoration. This repository does not yet include an automated upgrade path from older installations.

See the [installation guide](docs/installation.md) and [release notes](CHANGELOG.md).

## License

[Apache License 2.0](LICENSE). Third-party dependencies retain their own licenses.

## Automatic note PDFs

See [the optional PDF service](pdf-sync/README.md) for one automatically refreshed server-side PDF per note.
