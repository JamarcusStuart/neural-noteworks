# Installation

This is a fresh-install release candidate for Linux with rootful Docker, Docker Compose v2 (including --wait), Git, Bash, Python 3 and OpenSSL. Building requires internet access. The existing test and release-candidate stacks are not automatically upgraded or imported.

## Private preview

From a new checkout, run `bash start.sh init --project noteworks --port 3011` and `bash start.sh`. Enter an email and unique password of 12–128 characters. The first account is an administrator. Open http://localhost:3011; use an SSH tunnel on a remote host. Choose a distinct project and port for each installation. Keep the generated .env private and backed up.

Use `bash start.sh ps` for health and `bash start.sh stop` to stop this instance. Do not delete volumes to troubleshoot.

## HTTPS deployment

Use an unused project, internal HTTP health port, private Docker network, HTTPS port and hostname. The HTTPS port must match the exact browser origin, including its non-default port. Database and API ports are not published. The frontend's fixed IP is reserved outside Docker's dynamic allocation range and is the only trusted proxy, and forwarded headers are overwritten at that proxy.

Example, initially bound to loopback:

```bash
bash start.sh init --project noteworks-live --port 3012 \
  --origin https://notes.example.com:1999 --https-port 1999 \
  --https-bind 127.0.0.1 --app-subnet 172.30.199.0/29
sudo bash scripts/prepare-certificate.sh noteworks-live notes.example.com \
  /absolute/path/to/fullchain.pem /absolute/path/to/privkey.pem
bash start.sh
python3 verify.py
```

Ensure the subnet is unused on the host, and supply a publicly trusted certificate for the hostname. The certificate helper checks validity, the hostname and the matching private key. It copies only that certificate into a restricted host directory, mounted read-only in the frontend. Do not paste private keys into chat, commit them to Git, or make the certificate directory public. Re-run the helper after the source certificate renews, and confirm nginx reload and HTTPS connectivity. Schedule certificate renewal based on the certificate manager on your host.

Once verified, change HTTPS_BIND in the local .env to the intended host IP, or 0.0.0.0 for all IPv4 interfaces. Keep WEB_PORT private. Run `bash start.sh up -d --no-build --wait` and test again from a separate device. Open only the necessary HTTPS port at the firewall/router. A publicly accessible server needs security updates, strong administrator credentials, tested backups and monitoring; this candidate has not undergone an independent production security audit.

### Dedicated storage

For a new instance, optionally pass `--data-dir /path/on/your/storage` with the init command. Before initializing, create its database directory and media directory on the mounted disk, restricting their permissions. The media directory and its objects and tmp children must be owned by UID/GID 1000:1000 with mode 0700. PostgreSQL initializes and owns its database directory. Check that the intended filesystem is mounted before starting. The default uses Docker-managed named volumes. Do not switch storage modes for an existing project without a migration plan.

## Optional media broker on Linux

After starting the instance, run `bash broker/build.sh` then `bash broker/enable.sh`. The latter installs dedicated systemd units and a persistent socket with a 256 MiB tmpfs. It validates or provides the neural-broker UID/GID 2002 and neural-file-exchange GID 2000 identities and expects rootful Docker without userns-remap. The broker has Docker access, which is privileged. Use only on a trusted host. It must not replace an existing installation's broker. Run `bash broker/test.sh` after installation and again after reboot.

Only one instance should use this broker unless it is separately configured and isolated. A shared broker is not an account isolation boundary. Without the broker, image/video/PDF processing requiring it is unavailable.

## Verification and maintenance

`python3 verify.py` signs in, verifies origin guards, cookie attributes and administrator access, creates a test workspace and note, restarts the containers, checks persistence and logs out. This creates test data and interrupts active sessions.

`bash scripts/backup.sh /absolute/private/backup/directory` briefly stops the frontend and API to snapshot the database and media. It restores the database in a disposable container, checks referenced attachment hashes, and records a successful backup in the admin panel. Keep a separately secured backup of .env, your deployment configuration and the source revision. Retain verified backup copies on a separate disk or system. Arrange a full restore drill and automated backup schedule before relying on the service. The backup does not restore files into the live instance.

`bash scripts/cleanup.sh` processes queued attachment removal through the limited cleanup role. Do not start other writers or cleanup processes while performing a backup.

The setup SQL combines all schema changes for fresh installations. Do not run the standalone Drizzle migration command against this database. Existing RC installs without the installation-ready marker need a separate upgrade plan.
