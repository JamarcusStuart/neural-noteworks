# Release notes

## Unreleased · RC3

- Added per-installation configuration, dedicated storage and HTTPS with scoped proxy trust.
- Made first-admin creation atomic and added a database initialization marker.
- Added independent persistent media broker units and verified database/media snapshot tooling.
- Added automated HTTPS, restart and snapshot checks to CI.

These changes are for fresh installations. Run the full server checks before public deployment.

## RC2

- Added a fresh-install Compose stack with persistent PostgreSQL and media volumes.
- Fixed schema directory access during database initialization and terminal input handling after first account creation.
- Added a Linux media broker with locally pinned image and video workers.
- Added a container build workflow and a restart test for administrator access and note persistence.

### Known limits

The broker installer expects specific host accounts and numeric IDs. RC2 uses a fixed Compose project name and loopback HTTP. Existing databases require a separate migration plan. A successful container restart does not establish that host reboot recovery or backup restoration works.

## Unreleased PDF sync

Optional offline server-side PDF rendering, backfill, automatic replacement and deletion.
