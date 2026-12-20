# Security

This is a beta release. The default HTTP configuration is for private loopback previews only. For network access, follow the HTTPS installation guide. No independent production security audit has been completed.

## Reporting a vulnerability

Use the repository’s Security tab to submit a private report if available. If private reporting is unavailable, open an issue requesting a private contact channel without including vulnerability details. Include the affected commit, impact and a minimal example using synthetic data in the private report.

Never attach credentials, session cookies, raw configuration output, database dumps, user uploads or unredacted logs. If a credential has already been exposed, revoke it and replace it.

## Operator checklist

- Keep the generated .env file private and store a protected recovery copy separately.
- Treat broker administration as privileged. Review the service definitions before enabling them. Never pass the Docker socket to the API or media workers.
- Restrict access to the host and backups. Check restoration on a separate machine before an upgrade.
- Keep test installations separate from live data. The included verifier restarts services.
