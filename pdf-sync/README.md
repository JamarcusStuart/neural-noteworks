# Automatic note PDFs

Optional Linux operator service for installations using this Compose stack.
Run as the trusted Docker operator with Python 3.11+, sudo and systemd. Use a
dedicated private directory outside Git and the web root. Replace the example
project and directory with your own. The parent directory must exist.

    bash pdf-sync/check.sh myproject
    bash pdf-sync/install.sh myproject /srv/myproject/current-pdfs

The check builds the local renderer, runs synthetic tests and exports the
current database twice into a temporary private directory. The installer
starts a systemd timer. It checks for changes 15 seconds after each completed
pass. A large initial export takes longer. One private file per note ID is
replaced atomically after a successful render and revision check. Deleting
a note removes its current PDF on reconciliation. The hidden index tracks
versions. Use a different output directory per installation. Do not edit
the PDFs in place. Stop the timer and service before maintenance or restore.

    sudo systemctl disable --now myproject-pdf-sync.timer
    sudo systemctl stop myproject-pdf-sync.service
    sudo journalctl -u myproject-pdf-sync.service -n 12

The controller is a privileged host operation with Docker access and runs
read-only postgres queries across all accounts. Only trusted operators should
access the directory. Rendering runs offline with no database credentials,
read-only media and only note-linked WebP keys supplied by the query. PDFs
are unencrypted. They consume additional disk space outside attachment quotas.
Back up database and media as usual. PDFs are derived files excluded from
those archives. After a restore, rebuild into a fresh empty directory.

Print layout uses Letter paper and DejaVu fonts. Videos and external images
are labeled placeholders, links are styled text, and charts include their
data table. Floating objects flow in document order. Complex scripts,
emoji, very large tables or images and custom fonts may differ or fail.
A failed render keeps the previous PDF and retries. Check the service logs.
This adds no browser endpoint or PDF editing features.
