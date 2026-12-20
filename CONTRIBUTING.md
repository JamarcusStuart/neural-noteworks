# Contributing

Start with a small example of what you want to change. For a bug, include the commit, browser or OS, reproduction steps, expected behavior and actual result. Use invented notes and accounts. Follow [the security guide](SECURITY.md) for sensitive reports.

## Before opening a pull request

1. Work on a branch in a fresh development checkout. Use a separate Docker host if you already run RC2.
2. Run `bash start.sh build` to build all three services. For a runtime check, use the [installation guide](docs/installation.md).
3. Test the affected workflow. For changes to account or workspace access, include a negative test with a second account.
4. Describe the test results and any migration or rollback implications. For visible changes include screenshots with synthetic data.

Keep generated binaries, secrets and database files out of commits. Regenerate the tracked source manifest after staging changes with the following Bash command on Linux.

```bash
git ls-files -z -- ':!manifest' | LC_ALL=C sort -z | while IFS= read -r -d '' path; do sha256sum "./$path"; done > manifest
sha256sum -c --quiet manifest
git add manifest
```
